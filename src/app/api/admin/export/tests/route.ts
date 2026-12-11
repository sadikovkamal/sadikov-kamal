import JSZip from "jszip";
import { auditExport, exportGate, fileResponse, resolveTarget } from "@/lib/export/auth";
import { warningsCsv } from "@/lib/export/format";
import { buildTestsExport } from "@/lib/export/tests";
import { readImageBytes } from "@/lib/export/storage";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export/tests?owner=
 *
 * The owner's tests in the tests import format: `tests.xlsx` (header row
 * only when there are none). Several files (500+ rows, images or
 * warnings) come as testlar.zip. Reads only; one audit row.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await exportGate();
  if ("response" in gate) return gate.response;
  const params = new URL(request.url).searchParams;
  const target = await resolveTarget(gate.user, params);
  if ("error" in target) return Response.json({ ok: false, error: target.error }, { status: 400 });

  try {
    const out = await buildTestsExport({
      ownerId: target.owner.id,
      baseUrl: getR2PublicUrlOrEmpty(),
      fetchBytes: readImageBytes,
    });
    await auditExport(gate.user, "export.tests", { ...target, filterLabel: "hammasi" }, {
      tests: out.count,
      warnings: out.warnings.length,
    });
    const headers = { "X-Export-Count": String(out.count), "X-Export-Warnings": String(out.warnings.length) };
    const only = out.files.size === 1 && out.warnings.length === 0 ? out.files.get("tests.xlsx") : undefined;
    if (only) {
      return fileResponse(only, "tests.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", headers);
    }
    const zip = new JSZip();
    for (const [name, bytes] of out.files) zip.file(name, bytes);
    if (out.warnings.length) zip.file("testlar_ogohlantirishlar.csv", warningsCsv(out.warnings));
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    return fileResponse(bytes, "testlar.zip", "application/zip", headers);
  } catch (e) {
    console.error("[export] tests failed", e);
    return Response.json({ ok: false, error: "Testlarni tayyorlab bo'lmadi" }, { status: 500 });
  }
}
