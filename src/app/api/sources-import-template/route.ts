import { requireRole } from "@/lib/auth";
import { taxonomyTemplateXlsx } from "@/lib/taxonomy/taxonomy-xlsx";

// Generated on every request so the template stays in sync with the
// import contract; exceljs uses Buffer → force the Node runtime.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Starter `.xlsx` for the sources importer (name, parent_id, description, slug, parent_slug). */
export async function GET() {
  await requireRole("teacher");
  return xlsxResponse(await taxonomyTemplateXlsx("sources"), "manbalar-namuna.xlsx");
}

function xlsxResponse(bytes: Uint8Array, filename: string) {
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
