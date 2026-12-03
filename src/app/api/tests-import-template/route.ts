import { requireRole } from "@/lib/auth";
import { testsTemplateXlsx } from "@/lib/tests/tests-xlsx";

// exceljs uses Buffer → force the Node runtime.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Starter `.xlsx` for the test importer (roadmap 3.2.5). */
export async function GET() {
  await requireRole("teacher");
  return new Response(new Uint8Array(await testsTemplateXlsx()), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="testlar-namuna.xlsx"',
      "Cache-Control": "private, max-age=300",
    },
  });
}
