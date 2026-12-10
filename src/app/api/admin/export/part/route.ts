import { auditExport, exportGate, fileResponse, PROBLEM_CODE, resolveTarget } from "@/lib/export/auth";
import { partFileName } from "@/lib/export/format";
import { buildPart, ExportFilterError } from "@/lib/export/problems";
import { getObjectBytes, getR2PublicUrlOrEmpty } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export/part?owner=&source=&topic=&age=&from=P…&to=P…&n=1&total=11
 *
 * One problems_NN.zip (import v3: problems/*.md + images/) — the
 * filter's problems with codes in [from, to], as planned by the
 * manifest. Reads only; one audit row.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await exportGate();
  if ("response" in gate) return gate.response;
  const params = new URL(request.url).searchParams;
  const target = await resolveTarget(gate.user, params);
  if ("error" in target) return Response.json({ ok: false, error: target.error }, { status: 400 });
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const n = Number(params.get("n") ?? "1");
  const total = Number(params.get("total") ?? "1");
  if (!PROBLEM_CODE.test(from) || !PROBLEM_CODE.test(to) || !(n >= 1) || !(total >= n)) {
    return Response.json({ ok: false, error: "from/to/n noto'g'ri" }, { status: 400 });
  }
  const file = partFileName(n, total);

  try {
    const part = await buildPart({
      ownerId: target.owner.id,
      filter: target.filter,
      baseUrl: getR2PublicUrlOrEmpty(),
      from,
      to,
      fetchBytes: (k) => getObjectBytes(k),
    });
    await auditExport(gate.user, "export.part", target, {
      file,
      from,
      to,
      problems: part.count,
      images: part.imageCount,
      warnings: part.warnings.length,
    });
    return fileResponse(part.zip, file, "application/zip", {
      "X-Export-Count": String(part.count),
      "X-Export-Warnings": String(part.warnings.length),
    });
  } catch (e) {
    if (e instanceof ExportFilterError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error("[export] part failed", e);
    return Response.json({ ok: false, error: "ZIP tayyorlab bo'lmadi" }, { status: 500 });
  }
}
