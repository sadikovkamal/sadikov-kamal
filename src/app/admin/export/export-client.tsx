"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Notice, Panel, StatusChip, TableScroll } from "@/components/grafit";
import {
  exportStamp,
  indexCsv,
  readmeText,
  warningsCsv,
  type ExportWarning,
  type IndexRow,
} from "@/lib/export/format";
import { verifyPartZip } from "@/lib/export/verify";

export interface Option {
  id: string;
  label: string;
}

interface Part {
  n: number;
  file: string;
  from: string;
  to: string;
  count: number;
  imageCount: number;
  bytes: number;
}

interface Manifest {
  ok: true;
  owner: { id: string; fullName: string };
  filterLabel: string;
  generatedAt: string;
  total: number;
  parts: Part[];
  index: IndexRow[];
  warnings: ExportWarning[];
  withMethods: number;
  missingImages: { code: string; key: string }[];
}

const select = "inp h-11 w-full text-base sm:h-[30px] sm:text-[12.5px]";
const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function fetchOnce(url: string): Promise<{ blob: Blob; name: string }> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    const j = (await res.json().catch(() => null)) as { error?: string } | null;
    const err = new Error(
      j?.error ??
        (res.status >= 500
          ? `server ${res.status} qaytardi (Cloudflare resurs chegarasi yoki vaqtinchalik xato)`
          : `Xato ${res.status}`)
    ) as Error & { retry?: boolean };
    err.retry = res.status >= 500;
    throw err;
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "export.bin";
  return { blob: await res.blob(), name };
}

/** Download with up to 2 retries on 5xx / network errors. */
async function fetchFile(url: string, label = "fayl"): Promise<{ blob: Blob; name: string }> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchOnce(url);
    } catch (e) {
      const retry = e instanceof TypeError || (e as { retry?: boolean }).retry;
      if (!retry || attempt >= 3) {
        throw new Error(`${label}: ${e instanceof Error ? e.message : String(e)}`);
      }
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/** Admin export UI: plan → per-part downloads, or everything in one ZIP built in the browser. */
export function ExportClient(props: {
  teachers: Option[];
  ownerId: string;
  ownerName: string;
  problemCount: number;
  sources: Option[];
  topics: Option[];
  ageCategories: Option[];
}) {
  const router = useRouter();
  const [source, setSource] = useState("");
  const [topic, setTopic] = useState("");
  const [age, setAge] = useState("");
  const [deep, setDeep] = useState(false);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const query = (extra: Record<string, string | number> = {}) => {
    const p = new URLSearchParams({ owner: props.ownerId });
    if (source) p.set("source", source);
    if (topic) p.set("topic", topic);
    if (age) p.set("age", age);
    for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
    return p.toString();
  };
  const partUrl = (pt: Part, total: number) =>
    `/api/admin/export/part?${query({ from: pt.from, to: pt.to, n: pt.n, total })}`;

  /**
   * One part, checked: every planned image file is there and no `.md`
   * still points at storage (`](r2:`). The server stops a part's stream at
   * an image it can't read; the reason is then asked with `&check=1`.
   */
  const getPart = async (pt: Part, total: number) => {
    // Which images storage can't give — asked when a part came back broken.
    const reason = async (why: string): Promise<never> => {
      setBusy(`${pt.file}: rasmlar tekshirilmoqda…`);
      const res = await fetch(`/api/admin/export/part?${query({ from: pt.from, to: pt.to, n: pt.n, total, check: 1 })}`, {
        cache: "no-store",
      }).catch(() => null);
      const j = (await res?.json().catch(() => null)) as { missing?: { code: string; key: string; reason: string }[] } | null;
      if (j?.missing?.length) {
        const list = j.missing.slice(0, 5).map((x) => `${x.code}: ${x.key} (${x.reason})`).join("; ");
        throw new Error(`${pt.file}: ${j.missing.length} ta rasmni ombordan o'qib bo'lmadi — eksport to'xtatildi. ${list}`);
      }
      throw new Error(`${pt.file}: ${why}`);
    };
    let f: { blob: Blob; name: string };
    try {
      f = await fetchFile(partUrl(pt, total), pt.file);
    } catch (e) {
      return reason(e instanceof Error ? e.message : String(e));
    }
    const { default: JSZip } = await import("jszip");
    let zip: InstanceType<typeof JSZip>;
    try {
      zip = await JSZip.loadAsync(await f.blob.arrayBuffer());
    } catch {
      // The server cut the stream (a Worker limit): the ZIP never closed.
      return reason("ZIP oxirigacha kelmadi (server ulanishni uzdi)");
    }
    await verifyPartZip(zip, { file: pt.file, problems: pt.count, images: pt.imageCount });
    return f;
  };

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const plan = () =>
    run("Reja tuzilmoqda…", async () => {
      setManifest(null);
      const res = await fetch(`/api/admin/export/manifest?${query(deep ? { deep: 1 } : {})}`, { cache: "no-store" });
      const j = (await res.json()) as Manifest | { ok: false; error: string };
      if (!j.ok) throw new Error(j.error);
      setManifest(j);
    });

  const one = (url: string, label: string) =>
    run(label, async () => {
      const f = await fetchFile(url, label.replace(/…$/, ""));
      save(f.blob, f.name);
    });

  const all = (m: Manifest) =>
    run("Yig'ilmoqda…", async () => {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const stamp = exportStamp(new Date());
      for (const pt of m.parts) {
        setBusy(`${pt.file} (${pt.n}/${m.parts.length})…`);
        const f = await getPart(pt, m.parts.length);
        zip.file(f.name, await f.blob.arrayBuffer(), { compression: "STORE" });
      }
      setBusy("Taksonomiya…");
      const tx = await fetchFile(`/api/admin/export/taxonomy?owner=${props.ownerId}`);
      const inner = await JSZip.loadAsync(await tx.blob.arrayBuffer());
      for (const e of Object.values(inner.files)) {
        if (!e.dir) zip.file(e.name, await e.async("uint8array"));
      }
      setBusy("Testlar…");
      const ts = await fetchFile(`/api/admin/export/tests?owner=${props.ownerId}`);
      if (ts.name.endsWith(".xlsx")) {
        zip.file(ts.name, await ts.blob.arrayBuffer());
      } else {
        const t = await JSZip.loadAsync(await ts.blob.arrayBuffer());
        for (const e of Object.values(t.files)) if (!e.dir) zip.file(e.name, await e.async("uint8array"));
      }
      zip.file("index.csv", indexCsv(m.index));
      if (m.warnings.length) zip.file("ogohlantirishlar.csv", warningsCsv(m.warnings));
      zip.file(
        "README.txt",
        readmeText({
          owner: m.owner.fullName,
          generatedAt: m.generatedAt,
          filterLabel: m.filterLabel,
          total: m.total,
          parts: m.parts.length,
        })
      );
      setBusy("ZIP yozilmoqda…");
      save(await zip.generateAsync({ type: "blob", compression: "STORE" }), `export_${stamp}.zip`);
    });

  const errors = manifest?.warnings.filter((w) => w.level === "xato").length ?? 0;
  const blocked = (manifest?.missingImages.length ?? 0) > 0;
  const notes = (manifest?.warnings.length ?? 0) - errors;

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Filtr" bodyClassName="flex flex-col gap-3 p-4">
        <label className="flex flex-col gap-1 text-[12.5px] text-ink2">
          O&apos;qituvchi (kimning banki)
          <select
            className={select}
            value={props.ownerId}
            onChange={(e) => router.push(`/admin/export?owner=${e.target.value}`)}
            disabled={!!busy}
          >
            {props.teachers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-[12.5px] text-ink2">
            Manba (ichidagilari bilan)
            <select className={select} value={source} onChange={(e) => setSource(e.target.value)} disabled={!!busy}>
              <option value="">Hammasi</option>
              {props.sources.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label.replace(/^ +/, (s) => "  ".repeat(s.length / 2))}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12.5px] text-ink2">
            Mavzu (ichidagilari bilan)
            <select className={select} value={topic} onChange={(e) => setTopic(e.target.value)} disabled={!!busy}>
              <option value="">Hammasi</option>
              {props.topics.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label.replace(/^ +/, (s) => "  ".repeat(s.length / 2))}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[12.5px] text-ink2">
            Yosh toifasi
            <select className={select} value={age} onChange={(e) => setAge(e.target.value)} disabled={!!busy}>
              <option value="">Hammasi</option>
              {props.ageCategories.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-ink2">
          <input type="checkbox" checked={deep} onChange={(e) => setDeep(e.target.checked)} disabled={!!busy} />
          Formulalarni ham KaTeX bilan tekshirish (sekinroq)
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn p sm" onClick={plan} disabled={!!busy}>
            Tayyorlash
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => one(`/api/admin/export/taxonomy?owner=${props.ownerId}`, "Taksonomiya…")}
            disabled={!!busy}
          >
            Taksonomiya (ZIP)
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => one(`/api/admin/export/taxonomy?owner=${props.ownerId}&file=taksonomiya.xlsx`, "Taksonomiya…")}
            disabled={!!busy}
          >
            taksonomiya.xlsx
          </button>
          <button
            type="button"
            className="btn sm"
            onClick={() => one(`/api/admin/export/tests?owner=${props.ownerId}`, "Testlar…")}
            disabled={!!busy}
          >
            tests.xlsx
          </button>
          {busy && <span className="muted text-[12.5px]" role="status">{busy}</span>}
        </div>
        <p className="subtle text-[12px]">
          {props.ownerName}: bazada {props.problemCount} ta masala. Har bir bo&apos;lak alohida so&apos;rov bilan
          tayyorlanadi (≤ 500 masala, import hajm chegarasida), shuning uchun katta eksport ham timeout bermaydi.
        </p>
      </Panel>

      {error && <Notice tone="err" title={error} />}

      {manifest && (
        <Panel
          title={`${manifest.total} ta masala · ${manifest.parts.length} ta ZIP`}
          actions={
            <>
              <button
                type="button"
                className="btn p sm"
                onClick={() => all(manifest)}
                disabled={!!busy || manifest.total === 0 || blocked}
              >
                Hammasini bitta ZIP
              </button>
              <button
                type="button"
                className="btn sm"
                onClick={() => save(new Blob([indexCsv(manifest.index)], { type: "text/csv" }), "index.csv")}
              >
                index.csv
              </button>
              {manifest.warnings.length > 0 && (
                <button
                  type="button"
                  className="btn sm"
                  onClick={() => save(new Blob([warningsCsv(manifest.warnings)], { type: "text/csv" }), "ogohlantirishlar.csv")}
                >
                  ogohlantirishlar.csv
                </button>
              )}
            </>
          }
        >
          {blocked && (
            <div className="px-4 pt-3">
              <Notice
                tone="err"
                title={`${manifest.missingImages.length} ta rasm omborda topilmadi — eksport qilinmaydi (rasm yo'qolmasligi uchun)`}
              >
                {manifest.missingImages
                  .slice(0, 10)
                  .map((x) => `${x.code}: ${x.key}`)
                  .join(", ")}
              </Notice>
            </div>
          )}
          <div className="flex flex-wrap gap-1.5 px-4 pt-3">
            <StatusChip tone="neutral" dot={false}>Filtr: {manifest.filterLabel}</StatusChip>
            {errors > 0 && <StatusChip tone="err" dot={false}>{errors} ta import xatosi bo&apos;ladi</StatusChip>}
            {notes > 0 && <StatusChip tone="warn" dot={false}>{notes} ta diqqat</StatusChip>}
            {manifest.withMethods > 0 && (
              <StatusChip tone="info" dot={false}>
                {manifest.withMethods} ta masalada metod bor — import ularni o&apos;qimaydi
              </StatusChip>
            )}
          </div>
          <TableScroll className="mt-3">
            <table className="tbl min-w-[640px]">
              <thead>
                <tr>
                  <th scope="col">Fayl</th>
                  <th scope="col">Kodlar</th>
                  <th scope="col">Masala</th>
                  <th scope="col">Rasm</th>
                  <th scope="col">Hajm (taxm.)</th>
                  <th scope="col" />
                </tr>
              </thead>
              <tbody>
                {manifest.parts.map((pt) => (
                  <tr key={pt.n}>
                    <td className="mono">{pt.file}</td>
                    <td className="mono text-[12px]">
                      {pt.from} – {pt.to}
                    </td>
                    <td>{pt.count}</td>
                    <td>{pt.imageCount}</td>
                    <td>{mb(pt.bytes)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn sm"
                        disabled={!!busy || blocked}
                        onClick={() =>
                          run(`${pt.file}…`, async () => {
                            const f = await getPart(pt, manifest.parts.length);
                            save(f.blob, f.name);
                          })
                        }
                      >
                        Yuklab olish
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
          {manifest.warnings.length > 0 && (
            <details className="border-t border-line px-4 py-3 text-[12.5px]">
              <summary className="cursor-pointer text-ink2">Ogohlantirishlar ({manifest.warnings.length})</summary>
              <ul className="mt-2 flex max-h-80 flex-col gap-1 overflow-y-auto">
                {manifest.warnings.slice(0, 500).map((w, i) => (
                  <li key={i}>
                    <span className="mono">{w.ref}</span>{" "}
                    <StatusChip tone={w.level === "xato" ? "err" : "warn"} dot={false}>{w.level}</StatusChip>{" "}
                    {w.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>
      )}
    </div>
  );
}
