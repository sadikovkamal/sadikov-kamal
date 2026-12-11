import { auditExport, exportGate, resolveTarget } from "@/lib/export/auth";
import { buildManifest, ExportFilterError } from "@/lib/export/problems";
import { imageSize } from "@/lib/export/storage";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/export/manifest?owner=&source=&topic=&age=[&deep=1]
 *
 * Temporary export (src/lib/export/config.ts). Plans the problem export:
 * how many problems the filter matches, how they split into
 * problems_NN.zip parts (≤ 500 each, within the import size limits), the
 * index.csv rows and the pre-flight warnings. Reads only; one audit row.
 */
export async function GET(request: Request): Promise<Response> {
  const gate = await exportGate();
  if ("response" in gate) return gate.response;
  const params = new URL(request.url).searchParams;
  const target = await resolveTarget(gate.user, params);
  if ("error" in target) return Response.json({ ok: false, error: target.error }, { status: 400 });

  try {
    const manifest = await buildManifest({
      ownerId: target.owner.id,
      filter: target.filter,
      baseUrl: getR2PublicUrlOrEmpty(),
      sizeOf: imageSize,
      deep: params.get("deep") === "1",
    });
    await auditExport(gate.user, "export.problems", target, {
      problems: manifest.total,
      parts: manifest.parts.length,
      warnings: manifest.warnings.length,
    });
    return Response.json(
      { ok: true, owner: target.owner, filterLabel: target.filterLabel, generatedAt: new Date().toISOString(), ...manifest },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (e) {
    if (e instanceof ExportFilterError) return Response.json({ ok: false, error: e.message }, { status: 400 });
    console.error("[export] manifest failed", e);
    return Response.json({ ok: false, error: "Eksport rejasini tuzib bo'lmadi" }, { status: 500 });
  }
}
