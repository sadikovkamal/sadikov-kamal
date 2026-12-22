// Smoke for the chunked problem import (500 problems): chunk sizes, one
// write transaction per chunk, progress on the batch, idempotent retries,
// an interrupted run shown as "partial" with the row it stopped at,
// resume, a stale run, re-upload = upsert by external_id (no duplicates),
// mode "all" stopping at a bad problem, stable image keys.
// Stub uploader and an in-memory ZIP reader: R2 is never touched.
//
// Run: NODE_OPTIONS="--conditions=react-server" npx tsx scripts/import-chunked-smoke.ts

import "../src/db/load-env";

import JSZip from "jszip";
import { eq, inArray, like, sql } from "drizzle-orm";
import { db } from "../src/db";
import { ageCategories, images, importBatches, problems, sources, topics } from "../src/db/schema";
import { parseBundle } from "../src/lib/import/parse";
import {
  CHUNK_LIMITS,
  ChunkError,
  chunkEnd,
  markStopped,
  resumeRun,
  runImportChunk,
  runSummary,
  sha256Hex,
  startChunkedImport,
  validateSlice,
} from "../src/lib/import/chunked";
import type { ImageUploader } from "../src/lib/import/execute";
import { listBatches, undoBatch } from "../src/lib/imports/batches";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

// 1×1 PNG.
const PNG = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="),
  (c) => c.charCodeAt(0)
);

const cpu = () => {
  const u = process.cpuUsage();
  return (u.user + u.system) / 1000;
};

async function main() {
  const OWNER = (await db.query.users.findFirst({ where: (u, { eq }) => eq(u.email, "admin@example.com") }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  const allSources = await db.select({ id: sources.id, code: sources.code, parentId: sources.parentId }).from(sources).where(eq(sources.ownerId, OWNER));
  const src = allSources.find((s) => !parentIdSet(allSources).has(s.id));
  const allTopics = await db.select({ id: topics.id, code: topics.code, parentId: topics.parentId }).from(topics).where(eq(topics.ownerId, OWNER));
  const leaf = allTopics.find((t) => !parentIdSet(allTopics).has(t.id));
  const [age] = await db.select().from(ageCategories).where(eq(ageCategories.ownerId, OWNER)).limit(1);
  assert(src && leaf && age, "taxonomy empty — run npm run db:seed");

  const tag = `CHSMOKE${Date.now()}`;
  const N = 500;
  // Problem i uses its own image every 10th problem, and every problem
  // with i % 7 === 0 also uses one shared image (spans chunks).
  const build = async (badAt?: number) => {
    const z = new JSZip();
    for (let i = 1; i <= N; i++) {
      const math = Array.from({ length: 6 }, (_, k) => `$\\frac{a_${k}+${i}}{\\sqrt{b^2+${k}}}$ va $$\\sum_{n=1}^{${k + 2}} n^2$$`).join(" ");
      const imgs = [i % 10 === 0 ? `![](images/p${i}.png)` : "", i % 7 === 0 ? "![](images/shared.png)" : ""].join("\n");
      const topic = i === badAt ? "T999999" : leaf.code;
      z.file(
        `problems/${String(i).padStart(3, "0")}.md`,
        `---\nexternal_id: ${tag}-${i}\nsource: ${src.code}\nage_categories: [${age.code}]\ntopics: [${topic}]\n---\n\n# Shart\n\nMasala ${i}. ${math}\n${imgs}\n\n# Javob\n\n$${i}$\n\n# Yechim\n\nYechim ${math}\n`
      );
      if (i % 10 === 0) z.file(`images/p${i}.png`, PNG);
    }
    z.file("images/shared.png", PNG);
    return new Uint8Array(await z.generateAsync({ type: "uint8array", compression: "DEFLATE" }));
  };

  const uploads: string[] = [];
  const upload: ImageUploader = async (bytes, prefix, name) => {
    assert(name, "chunked import passes a stable name");
    const storageKey = `${prefix}/${name}.png`;
    uploads.push(storageKey);
    return { storageKey, sizeBytes: bytes.byteLength, mimeType: "image/png" };
  };

  const zip = await build();
  const sha = await sha256Hex(zip);
  const bundle = await parseBundle(zip);
  assert(bundle.problems.length === N, "500 problems parsed");
  console.log(`ZIP ${Math.round(zip.byteLength / 1024)} KB, ${N} problems, ${bundle.images.size} images`);
  const batchIds: string[] = [];

  /** Drive a run like the browser does; `failAt` makes that chunk's read throw. */
  const drive = async (batchId: string, from: number, failAt?: number) => {
    let at = from;
    const stats: { problems: number; uploads: number; cpu: number; ms: number }[] = [];
    for (;;) {
      const before = uploads.length;
      const c0 = cpu();
      const t0 = Date.now();
      const progress = await runImportChunk({
        ownerId: OWNER,
        batchId,
        from: at,
        upload,
        readZip: async () => {
          if (at === failAt) throw new Error("simulated 503");
          return zip;
        },
      });
      stats.push({ problems: progress.processed - at, uploads: uploads.length - before, cpu: cpu() - c0, ms: Date.now() - t0 });
      if (progress.done) return { progress, stats };
      at = progress.processed;
    }
  };

  try {
    // [0] preview in slices of 100: merged report = whole-file report.
    let from = 0;
    let ok = 0;
    let slices = 0;
    let maxSliceCpu = 0;
    for (;;) {
      const c0 = cpu();
      const { to, validation } = await validateSlice(bundle, OWNER, from);
      maxSliceCpu = Math.max(maxSliceCpu, cpu() - c0);
      assert(validation.problems.length === to - from && to - from <= CHUNK_LIMITS.validateProblems, "slice size");
      ok += validation.okCount;
      slices++;
      if (to >= N) break;
      from = to;
    }
    assert(ok === N && slices === 10, `preview slices ok=${ok} slices=${slices}`);
    console.log(`[0] preview: 10 slices of 50, all ok (max ${Math.round(maxSliceCpu)} ms CPU per slice)`);

    // [1] chunk boundaries respect both limits.
    let a = 0;
    while (a < N) {
      const b = chunkEnd(bundle, a);
      const imgs = new Set(bundle.problems.slice(a, b).flatMap((p) => p.imageRefs));
      assert(b - a <= CHUNK_LIMITS.maxProblems && b > a, "chunk problem cap");
      assert(imgs.size <= CHUNK_LIMITS.maxImages, `chunk image cap ${imgs.size}`);
      a = b;
    }
    console.log("[1] chunks: ≤50 problems and ≤20 images each");

    // [2] full run: 500 created, progress, report, one batch row.
    const r1 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_x.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}.zip` });
    batchIds.push(r1.batchId);
    const { progress: p1, stats } = await drive(r1.batchId, 0);
    assert(p1.done && p1.processed === N && p1.created === N && p1.updated === 0, JSON.stringify(p1));
    assert(stats.every((s) => s.problems <= 50 && s.uploads <= 20), "per-chunk caps held");
    const created = await db.select({ id: problems.id }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(created.length === N, `created ${created.length}`);
    const sum1 = await runSummary(r1.batchId, OWNER);
    assert(sum1.createdCodes.length === N && new Set(sum1.createdCodes).size === N, "500 distinct codes");
    const [b1] = await db.select().from(importBatches).where(eq(importBatches.id, r1.batchId));
    assert(b1!.status === "done" && b1!.report.length === N && b1!.nextRow === null, "batch done + report");
    // Images: shared.png has one stable key across chunks; rows point at it.
    const sharedKeys = new Set(
      (await db.select({ k: images.storageKey }).from(images).where(inArray(images.problemId, created.map((c) => c.id)))).map((r) => r.k)
    );
    assert(sharedKeys.size === 51, `51 distinct image keys (50 own + shared), got ${sharedKeys.size}`);
    const maxCpu = Math.max(...stats.map((s) => s.cpu));
    const maxMs = Math.max(...stats.map((s) => s.ms));
    console.log(
      `[2] 500 written in ${stats.length} chunks (max ${Math.round(maxCpu)} ms CPU, ${maxMs} ms wall per chunk); batch done; 51 image keys`
    );

    // [3] retried chunk after done / after a lost response: no writes.
    const again = await runImportChunk({ ownerId: OWNER, batchId: r1.batchId, from: 0, upload, readZip: async () => zip });
    assert(again.done && again.created === N, "retry is a no-op");
    const still = await db.select({ n: sql<number>`count(*)::int` }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(still[0]!.n === N, "no duplicates after retry");
    console.log("[3] retried chunk returns progress, writes nothing");

    // [4] re-upload of the same ZIP: 500 updated, still 500 rows.
    const r2 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_y.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}-2.zip` });
    batchIds.push(r2.batchId);
    const { progress: p2 } = await drive(r2.batchId, 0);
    assert(p2.updated === N && p2.created === 0, JSON.stringify(p2));
    const after = await db.select({ n: sql<number>`count(*)::int` }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(after[0]!.n === N, "upsert: no duplicates");
    console.log("[4] re-upload: 500 updated by external_id, 0 created, no duplicates");

    // [5] interrupted run: partial, row it stopped at, then resume.
    await db.delete(problems).where(like(problems.externalId, `${tag}-%`));
    const r3 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_z.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}-3.zip` });
    batchIds.push(r3.batchId);
    let failed = false;
    try {
      await drive(r3.batchId, 0, 150);
    } catch (e) {
      failed = e instanceof ChunkError;
    }
    assert(failed, "chunk at 150 failed with ChunkError");
    let row = (await listBatches(OWNER)).find((b) => b.id === r3.batchId)!;
    assert(row.status === "partial" && row.processedCount === 150 && row.createdCount === 150, JSON.stringify(row));
    assert(row.nextRow === "problems/151.md" && !!row.lastError, `stopped at ${row.nextRow}`);
    const written = await db.select({ n: sql<number>`count(*)::int` }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(written[0]!.n === 150, "150 kept");
    const res = await resumeRun(r3.batchId, OWNER);
    assert(res.processed === 150, "resume from 150");
    const { progress: p3 } = await drive(r3.batchId, 150);
    assert(p3.done && p3.created === N, JSON.stringify(p3));
    console.log("[5] interrupted at chunk 4: «qisman» 150/500, stopped at problems/151.md; resume → 500/500");

    // [6] browser gave up + stale run: both read as partial.
    const r4 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_w.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}-4.zip` });
    batchIds.push(r4.batchId);
    row = (await listBatches(OWNER)).find((b) => b.id === r4.batchId)!;
    assert(row.status === "running", "fresh run is running");
    await db.update(importBatches).set({ updatedAt: new Date(Date.now() - 10 * 60 * 1000) }).where(eq(importBatches.id, r4.batchId));
    row = (await listBatches(OWNER)).find((b) => b.id === r4.batchId)!;
    assert(row.status === "partial" && row.processedCount === 0 && row.nextRow === "problems/001.md", "stale run → partial");
    await markStopped(r4.batchId, OWNER, "Server javob bermadi");
    const [b4] = await db.select().from(importBatches).where(eq(importBatches.id, r4.batchId));
    assert(b4!.status === "partial" && b4!.lastError === "Server javob bermadi", "stop recorded");
    console.log("[6] killed run (no progress for 3 min) and a stop from the browser both show as «qisman»");

    // [7] mode "all": a bad problem stops the run at its chunk.
    await db.delete(problems).where(like(problems.externalId, `${tag}-%`));
    const bad = await build(120);
    const badBundle = await parseBundle(bad);
    const r5 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_v.zip`, bundle: badBundle, bundleSha: await sha256Hex(bad), mode: "all", filename: `${tag}-5.zip` });
    batchIds.push(r5.batchId);
    let msg = "";
    let at = 0;
    try {
      for (;;) {
        const p = await runImportChunk({ ownerId: OWNER, batchId: r5.batchId, from: at, upload, readZip: async () => bad });
        if (p.done) break;
        at = p.processed;
      }
    } catch (e) {
      msg = (e as Error).message;
    }
    row = (await listBatches(OWNER)).find((b) => b.id === r5.batchId)!;
    assert(msg.includes("problems/120.md") && row.status === "partial" && row.processedCount === 100, `${msg} ${JSON.stringify(row)}`);
    console.log(`[7] mode all: stopped at chunk with problems/120.md (100/500 kept): ${msg.slice(0, 60)}…`);

    // [8] a replaced staging file is refused.
    let refused = false;
    try {
      await runImportChunk({ ownerId: OWNER, batchId: r5.batchId, from: 100, upload, readZip: async () => zip });
    } catch (e) {
      refused = (e as Error).message.includes("o'zgargan");
    }
    assert(refused, "sha mismatch refused");
    console.log("[8] a different file under the same key is refused");

    // [9] concurrent duplicate chunk: only one writes.
    await db.delete(problems).where(like(problems.externalId, `${tag}-%`));
    const r6 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_u.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}-6.zip` });
    batchIds.push(r6.batchId);
    const twin = () => runImportChunk({ ownerId: OWNER, batchId: r6.batchId, from: 0, upload, readZip: async () => zip });
    const [t1, t2] = await Promise.allSettled([twin(), twin()]);
    const n6 = await db.select({ n: sql<number>`count(*)::int` }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(n6[0]!.n === 50, `twin chunk wrote ${n6[0]!.n}`);
    assert(t1.status === "fulfilled" && t2.status === "fulfilled", "both callers get progress");
    console.log("[9] the same chunk sent twice at once is written once");

    // [10] undo of a partial run removes what it created.
    const u = await undoBatch(r6.batchId, OWNER, { confirmLinked: false });
    assert(u.deleted === 50, `undo ${u.deleted}`);
    console.log("[10] partial run can be undone");

    // [11] undo lands while a chunk is in flight (after its first check):
    // the chunk must not write into the undone run.
    const r7 = await startChunkedImport({ ownerId: OWNER, storageKey: `imports/${OWNER}_t.zip`, bundle, bundleSha: sha, mode: "all", filename: `${tag}-7.zip` });
    batchIds.push(r7.batchId);
    let undoneMsg = "";
    try {
      await runImportChunk({
        ownerId: OWNER,
        batchId: r7.batchId,
        from: 0,
        upload,
        readZip: async () => {
          await undoBatch(r7.batchId, OWNER, { confirmLinked: false });
          return zip;
        },
      });
    } catch (e) {
      undoneMsg = (e as Error).message;
    }
    const n7 = await db.select({ n: sql<number>`count(*)::int` }).from(problems).where(like(problems.externalId, `${tag}-%`));
    assert(n7[0]!.n === 0, `chunk wrote ${n7[0]!.n} problems into an undone run`);
    assert(undoneMsg === "Bu import bekor qilingan", `undone run message: ${undoneMsg}`);
    console.log("[11] a chunk in flight while the run is undone writes nothing");

    console.log("\nChunked import smoke: PASSED");
  } finally {
    await db.delete(problems).where(like(problems.externalId, `${tag}-%`));
    if (batchIds.length) await db.delete(importBatches).where(inArray(importBatches.id, batchIds));
  }
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
