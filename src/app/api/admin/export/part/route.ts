import { auditExport, exportGate, PROBLEM_CODE, resolveTarget } from "@/lib/export/auth";
import { partFileName } from "@/lib/export/format";
import { checkPartImages, ExportFilterError, streamPart } from "@/lib/export/problems";
import { readImageBytes } from "@/lib/export/storage";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export/part?owner=&source=&topic=&age=&from=P…&to=P…&n=1&total=11
 *
 * One problems_NN.zip (import v3: problems/*.md + images/) — the
 * filter's problems with codes in [from, to], as planned by the
 * manifest, streamed. Reads only; one audit row.
 *
 * `&check=1`: no ZIP — JSON { ok, missing: [{code, key, reason}] }, the
 * images of the part storage can't give. A part's stream stops at such an
 * image (a lost image is never exported), and the browser asks this then.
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

  if (params.get("check") === "1") {
    try {
      const missing = await checkPartImages({
        ownerId: target.owner.id,
        filter: target.filter,
        baseUrl: getR2PublicUrlOrEmpty(),
        from,
        to,
        fetchBytes: readImageBytes,
      });
      return Response.json({ ok: true, missing }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (e) {
      console.error("[export] part check failed", e);
      return Response.json({ ok: false, error: "Rasmlarni tekshirib bo'lmadi" }, { status: 500 });
    }
  }

  try {
    // Streamed: images are fetched, written and dropped one by one, so a
    // 20 MB part stays well inside the Worker's 128 MB (a buffered ZIP
    // didn't and came back as HTTP 503).
    const part = await streamPart({
      ownerId: target.owner.id,
      filter: target.filter,
      baseUrl: getR2PublicUrlOrEmpty(),
      from,
      to,
      fetchBytes: readImageBytes,
    });
    await auditExport(gate.user, "export.part", target, {
      file,
      from,
      to,
      problems: part.count,
      images: part.plannedImages,
    });
    return new Response(part.stream, {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${file}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Export-Count": String(part.count),
      },
    });
  } catch (e) {
    if (e instanceof ExportFilterError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error("[export] part failed", e);
    return Response.json({ ok: false, error: "ZIP tayyorlab bo'lmadi" }, { status: 500 });
  }
}
