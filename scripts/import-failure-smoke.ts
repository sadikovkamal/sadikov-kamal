// Failure-path smoke for v2 import.
//
// Builds a ZIP with several broken problems and confirms the validator
// surfaces each kind of error. Because v2 hard-stops on any error,
// the chunked import would never reach executeImport with these inputs
// — so this script only exercises the validator.

import "../src/db/load-env";

import JSZip from "jszip";
import { asc, eq } from "drizzle-orm";
import { db } from "../src/db";
import { sources, ageCategories, topics, problems, problemSolutions } from "../src/db/schema";
import { parseBundle, splitSections } from "../src/lib/import/parse";
import { validateBundle } from "../src/lib/import/validate";
import { executeImport } from "../src/lib/import/execute";
import { deleteProblemTx } from "../src/lib/problems/mutations";
import { parentIdSet } from "../src/lib/taxonomy/hierarchy";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`assertion failed: ${msg}`);
}

async function main() {
  const OWNER = (await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.email, "admin@example.com"),
  }))?.id;
  assert(OWNER, "seeded admin missing — run npm run db:seed");
  // Pick one real code of each kind so the "good" block in the bundle
  // can actually pass validation; the rest deliberately use codes that
  // don't exist.
  // Must pick a LEAF source and topic (non-parent) so the "good" block
  // passes the new parent-guard check in the validator.
  const [oneAge] = await db
    .select({ code: ageCategories.code })
    .from(ageCategories)
    .where(eq(ageCategories.ownerId, OWNER))
    .limit(1);
  const allSources = await db
    .select({ id: sources.id, code: sources.code, parentId: sources.parentId })
    .from(sources)
    .where(eq(sources.ownerId, OWNER));
  const sourceParents = parentIdSet(allSources);
  const leafSource = allSources.find((s) => !sourceParents.has(s.id));
  const allTopics = await db
    .select({ id: topics.id, code: topics.code, parentId: topics.parentId })
    .from(topics)
    .where(eq(topics.ownerId, OWNER));
  const topicParents = parentIdSet(allTopics);
  const leafTopic = allTopics.find((t) => !topicParents.has(t.id));
  assert(oneAge && leafSource && leafTopic, "seed missing — run pnpm db:seed");
  const oneSource = leafSource;
  const oneTopic = leafTopic;

  const S = oneSource.code;
  const A = oneAge.code;
  const T = oneTopic.code;

  const zip = new JSZip();
  zip.file(
    "problems.md",
    `---
source: ${S}
age_categories: [${A}]
topics: [${T}]
---

# Shart

BAD-1: references a missing image.

![diagram](images/missing.png)

---

source: ${S}
age_categories: [${A}]
topics: [${T}]
---

(no Shart heading on purpose; whole body is empty)

---

source: S999999
age_categories: [${A}]
topics: [${T}]
---

# Shart

BAD-3: nonexistent source code.

---

source: ${S}
age_categories: [${A}]
topics: [${T}]
---

# Shart

GOOD-1: valid content, no images.
`
  );

  const zipBytes = new Uint8Array(await zip.generateAsync({ type: "uint8array" }));
  const bundle = await parseBundle(zipBytes);
  assert(bundle.bundleErrors.length === 0, `bundle errors: ${bundle.bundleErrors.join("; ")}`);
  assert(bundle.problems.length === 4, `parsed ${bundle.problems.length}, want 4`);
  console.log(`[1] parsed broken bundle: 4 blocks`);

  const report = await validateBundle(bundle, OWNER);
  assert(report.errorCount === 3, `errorCount=${report.errorCount}, want 3`);
  assert(report.okCount === 1, `okCount=${report.okCount}, want 1`);

  const missing = report.problems.find((p) =>
    p.errors.some((e) => e.includes("Rasm arxivda yo'q"))
  );
  assert(missing, "missing image error not surfaced");
  console.log(`[2] missing image surfaced: ${missing!.errors[0]}`);

  const emptyBody = report.problems.find((p) =>
    p.errors.some((e) => e.includes("Masala matni bo'sh"))
  );
  assert(emptyBody, "empty body not detected");
  console.log(`[3] empty body surfaced: ${emptyBody!.errors[0]}`);

  const badSource = report.problems.find((p) =>
    p.errors.some((e) => e.includes("Manba topilmadi"))
  );
  assert(badSource, "bad source code not detected");
  console.log(`[4] missing source code surfaced: ${badSource!.errors[0]}`);

  // Frontmatter errors are written for the teacher, in Uzbek.
  const fmZip = new JSZip();
  fmZip.file("problems/1.md", `---\nage_categories: []\ntopics: ${T}\n---\n\n# Shart\n\nX\n`);
  const fmBundle = await parseBundle(new Uint8Array(await fmZip.generateAsync({ type: "uint8array" })));
  const fmErrors = (await validateBundle(fmBundle, OWNER)).problems[0]?.errors ?? [];
  assert(fmErrors.includes("source: majburiy maydon"), `missing field: ${JSON.stringify(fmErrors)}`);
  assert(fmErrors.includes("age_categories: kamida bitta yosh toifasi kerak"), `empty list: ${JSON.stringify(fmErrors)}`);
  assert(fmErrors.includes("topics: qiymat turi noto'g'ri"), `wrong type: ${JSON.stringify(fmErrors)}`);
  console.log(`[4b] frontmatter errors in Uzbek: ${fmErrors.join(" | ")}`);

  const good = report.problems.find((p) => p.status === "ok");
  assert(good, "no ok problem found");
  console.log(`[5] one problem validated cleanly`);

  // --- Security: `---js` frontmatter must never be eval'd -----------------
  const g = globalThis as { __importPwned?: boolean };
  const jsFm = `---js\n{ source: (globalThis.__importPwned = true, "${S}") }\n---\n\n# Shart\n\nx\n`;
  for (const path of ["problems.md", "problems/p1.md"]) {
    const z = new JSZip();
    z.file(path, jsFm);
    const b = await parseBundle(await z.generateAsync({ type: "uint8array" }));
    assert(!g.__importPwned, `${path}: JS frontmatter was executed`);
    assert(
      b.problems.length > 0 && b.problems.every((p) => p.rawFrontmatter === null),
      `${path}: JS frontmatter not rejected`
    );
  }
  console.log(`[6] ---js frontmatter rejected without executing`);

  // --- Security: zip-bomb guards -------------------------------------------
  const many = new JSZip();
  many.file("problems.md", "x");
  for (let i = 0; i < 2000; i++) many.file(`junk/${i}.txt`, "");
  const manyB = await parseBundle(await many.generateAsync({ type: "uint8array" }));
  assert(
    manyB.bundleErrors.some((e) => e.includes("ta fayl bor")),
    `entry cap not enforced: ${manyB.bundleErrors.join("; ")}`
  );
  console.log(`[7] entry-count cap enforced`);

  // 60 MB of zeros deflates to ~60 KB. Then lie in the headers so the
  // declared size looks tiny — only the streaming budget can catch it.
  const bomb = new JSZip();
  bomb.file(
    "problems.md",
    `---\nsource: ${S}\nage_categories: [${A}]\ntopics: [${T}]\n---\n\n# Shart\n\n![x](images/a.png)\n`
  );
  bomb.file("images/a.png", new Uint8Array(60 * 1024 * 1024));
  const bombBytes = await bomb.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  const honest = await parseBundle(bombBytes);
  assert(
    honest.bundleErrors.some((e) => e.includes("MB dan oshib ketadi")),
    `declared-size cap not enforced: ${honest.bundleErrors.join("; ")}`
  );
  const view = new DataView(bombBytes.buffer, bombBytes.byteOffset, bombBytes.byteLength);
  for (let i = 0; i + 46 <= bombBytes.length; i++) {
    const sig = view.getUint32(i, true);
    if (sig === 0x04034b50 && view.getUint32(i + 22, true) > 1e6) view.setUint32(i + 22, 10, true);
    if (sig === 0x02014b50 && view.getUint32(i + 24, true) > 1e6) view.setUint32(i + 24, 10, true);
  }
  const lying = await parseBundle(bombBytes);
  assert(
    lying.bundleErrors.some((e) => e.includes("MB dan oshib ketadi")),
    `streaming cap not enforced: ${lying.bundleErrors.join("; ")}`
  );
  console.log(`[8] uncompressed-size cap enforced (declared + lying headers)`);

  // --- # Yechim sections become solutions (roadmap 2.2.5) -----------------
  const split = splitSections(
    "intro\n# Shart\n\nBody\n```\n# Yechim inside fence\n```\n# Yechim\n\nS1\n\n# Yechim 2\n\nS2\n"
  );
  assert(split.body.includes("# Yechim inside fence"), "fenced heading split the body");
  assert(!split.body.includes("intro"), "text above # Shart kept");
  assert(split.solutions.length === 2 && split.solutions[0] === "S1" && split.solutions[1] === "S2",
    `solutions=${JSON.stringify(split.solutions)}`);

  const fm = `---\nsource: ${S}\nage_categories: [${A}]\ntopics: [${T}]\n---\n\n`;
  const okZip = new JSZip();
  okZip.file("problems/a.md", `${fm}# Shart\n\nYECHIM-SMOKE $x^2$\n\n# Yechim\n\nBirinchi $x=1$\n\n# Yechim\n\nIkkinchi\n`);
  okZip.file("problems/b.md", `${fm}# Shart\n\nBad one\n\n# Yechim\n\n$\\frac{1}{$\n\n# Yechim\n\n![r](images/nope.png)\n`);
  const solBundle = await parseBundle(await okZip.generateAsync({ type: "uint8array" }));
  assert(solBundle.problems[0]!.solutionsMd.length === 2, "solutions not parsed");
  const solReport = await validateBundle(solBundle, OWNER);
  const bad = solReport.problems.find((p) => p.status !== "ok");
  assert(bad && bad.errors.some((e) => e.includes("1-yechim")) && bad.errors.some((e) => e.includes("2-yechim")),
    `solution errors: ${JSON.stringify(bad?.errors)}`);
  assert(solReport.okCount === 1, `okCount=${solReport.okCount}`);

  // Import only the valid one (no images, so R2 isn't touched).
  const okOnly = { ...solBundle, problems: [solBundle.problems[0]!] };
  const okReport = await validateBundle(okOnly, OWNER);
  const res = await executeImport({ bundle: okOnly, validation: okReport, uploadedBy: OWNER });
  assert(res.successCount === 1, `import failed: ${JSON.stringify(res.errorLog)}`);
  const created = await db.query.problems.findFirst({ where: eq(problems.code, res.createdCodes[0]!) });
  assert(created, "imported problem missing");
  const sols = await db
    .select({ bodyMd: problemSolutions.bodyMd })
    .from(problemSolutions)
    .where(eq(problemSolutions.problemId, created!.id))
    .orderBy(asc(problemSolutions.position));
  assert(sols.length === 2 && sols[0]!.bodyMd.startsWith("Birinchi") && sols[1]!.bodyMd === "Ikkinchi",
    `stored solutions: ${JSON.stringify(sols)}`);
  await deleteProblemTx(created!.id, OWNER);
  console.log(`[9] # Yechim sections imported as solutions; bad ones reported`);

  console.log(`\nFailure-path smoke: PASSED`);
  process.exit(0);
}

main().catch((e) => {
  console.error("Failure-path smoke FAILED:", e);
  process.exit(1);
});
