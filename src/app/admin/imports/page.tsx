import type { Metadata } from "next";
import { FileUp } from "lucide-react";
import { getOwnerScope } from "@/lib/auth/scope";
import { IMPORT_KIND_LABEL, listBatches, type ImportBatchListRow } from "@/lib/imports/batches";
import { EmptyState, StatusChip, TableScroll } from "@/components/grafit";
import { PageHeader } from "../_components/page-header";
import { UndoImportButton } from "./undo-button";
import { ResumeImportButton } from "./resume-button";

export const metadata: Metadata = {
  title: "Importlar — Admin",
  description: "Import tarixi, CSV hisobot va bekor qilish.",
};

const PARTS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tashkent",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function fmt(d: Date): string {
  const p = Object.fromEntries(PARTS.formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}.${p.month}.${p.year} · ${p.hour}:${p.minute}`;
}

function Counts({ b }: { b: ImportBatchListRow }) {
  return (
    <span className="flex flex-wrap gap-1">
      <StatusChip tone="ok" dot={false}>{b.createdCount} yangi</StatusChip>
      {b.updatedCount > 0 && <StatusChip tone="info" dot={false}>{b.updatedCount} yangilandi</StatusChip>}
      {b.skippedCount > 0 && <StatusChip tone="warn" dot={false}>{b.skippedCount} o&apos;tkazildi</StatusChip>}
    </span>
  );
}

function State({ b }: { b: ImportBatchListRow }) {
  if (b.status !== "done" && !b.undoneAt) {
    const of = `${b.processedCount} / ${b.totalCount ?? "?"}`;
    if (b.status === "running") return <StatusChip tone="info">davom etmoqda · {of}</StatusChip>;
    return (
      <span className="flex flex-col items-start gap-1">
        <StatusChip tone="warn">qisman · {of} ishlandi</StatusChip>
        {b.nextRow && (
          <span className="mono text-[11px] text-ink3">to&apos;xtadi: {b.nextRow}</span>
        )}
        {b.lastError && <span className="text-[11px] text-err">{b.lastError}</span>}
      </span>
    );
  }
  if (b.undoneAt && b.remaining === 0) return <StatusChip tone="neutral">bekor qilingan</StatusChip>;
  if (b.undoneAt) return <StatusChip tone="warn">qisman bekor ({b.remaining} qoldi)</StatusChip>;
  if (b.createdCount > 0 && b.remaining < b.createdCount)
    return <StatusChip tone="neutral">{b.remaining} ta qolgan</StatusChip>;
  return <StatusChip tone="ok">faol</StatusChip>;
}

/** Import runs (import v3 items 9–10): who, when, what; CSV report; undo. */
export default async function ImportsPage() {
  const { ownerId } = await getOwnerScope();
  const rows = await listBatches(ownerId);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Kontent"
        title="Importlar"
        subtitle="Har bir import: kim, qachon, nechta yozuv. Bekor qilish faqat import yaratgan yozuvlarni o'chiradi; yangilanganlar qaytarilmaydi."
      />
      {rows.length === 0 ? (
        <div className="card rise d2">
          <EmptyState icon={<FileUp />} title="Hozircha import yo'q">
            Kurs yoki masala (ZIP), test yoki taksonomiya (XLSX) import qilinganda shu yerda paydo bo&apos;ladi.
          </EmptyState>
        </div>
      ) : (
        <div className="card rise d2 overflow-hidden">
          <TableScroll>
            <table className="tbl min-w-[820px]">
              <thead>
                <tr>
                  <th scope="col" className="w-[150px]">Vaqt</th>
                  <th scope="col">Tur / fayl</th>
                  <th scope="col">Natija</th>
                  <th scope="col">Holat</th>
                  <th scope="col" className="w-[220px]" />
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => (
                  <tr key={b.id}>
                    <td className="mono muted whitespace-nowrap text-[12.5px]">
                      <time dateTime={b.createdAt.toISOString()}>{fmt(b.createdAt)}</time>
                      <span className="block text-[11px] text-ink3">{b.ownerName ?? "—"}</span>
                    </td>
                    <td className="min-w-0">
                      <span className="block text-ink">{IMPORT_KIND_LABEL[b.kind]}</span>
                      <span className="mono block truncate text-[11.5px] text-ink3">
                        {b.filename ?? "—"} · {b.mode === "skip" ? "xatolar o'tkazildi" : "hammasi yoki hech narsa"}
                      </span>
                    </td>
                    <td><Counts b={b} /></td>
                    <td><State b={b} /></td>
                    <td>
                      <span className="flex items-center justify-end gap-2">
                        <a
                          className="text-[12.5px] text-acc-ink underline"
                          href={`/api/import-batches/${b.id}/report`}
                          download
                        >
                          CSV
                        </a>
                        {b.resumable && (
                          <ResumeImportButton batchId={b.id} kind={b.kind === "courses" ? "courses" : "problems"} />
                        )}
                        {b.remaining > 0 && (
                          <UndoImportButton batchId={b.id} label={`${IMPORT_KIND_LABEL[b.kind]} · ${fmt(b.createdAt)}`} />
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScroll>
        </div>
      )}
    </div>
  );
}
