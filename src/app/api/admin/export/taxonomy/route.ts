import JSZip from "jszip";
import { auditExport, exportGate, fileResponse, resolveTarget } from "@/lib/export/auth";
import { warningsCsv } from "@/lib/export/format";
import { buildTaxonomyExport } from "@/lib/export/taxonomy";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export/taxonomy?owner=[&file=taksonomiya.xlsx]
 *
 * The owner's whole taxonomy (filters don't apply). Default: a ZIP with
 * taksonomiya.xlsx (all sheets), taxonomy/*.xlsx (importable, one kind
 * per file, ≤ 500 rows) and taksonomiya_ogohlantirishlar.csv when the
 * importer would refuse something. `?file=taksonomiya.xlsx`: that
 * workbook alone. Reads only; one audit row.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await exportGate();
  if ("response" in gate) return gate.response;
  const params = new URL(request.url).searchParams;
  const target = await resolveTarget(gate.user, params);
  if ("error" in target) return Response.json({ ok: false, error: target.error }, { status: 400 });

  try {
    const tx = await buildTaxonomyExport(target.owner.id);
    await auditExport(gate.user, "export.taxonomy", { ...target, filterLabel: "hammasi" }, {
      ...tx.counts,
      warnings: tx.warnings.length,
    });
    const headers = { "X-Export-Warnings": String(tx.warnings.length) };
    if (params.get("file") === "taksonomiya.xlsx") {
      return fileResponse(
        tx.files.get("taksonomiya.xlsx")!,
        "taksonomiya.xlsx",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers
      );
    }
    const zip = new JSZip();
    for (const [name, bytes] of tx.files) zip.file(name, bytes);
    if (tx.warnings.length) zip.file("taksonomiya_ogohlantirishlar.csv", warningsCsv(tx.warnings));
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    return fileResponse(bytes, "taksonomiya.zip", "application/zip", headers);
  } catch (e) {
    console.error("[export] taxonomy failed", e);
    return Response.json({ ok: false, error: "Taksonomiyani tayyorlab bo'lmadi" }, { status: 500 });
  }
}
