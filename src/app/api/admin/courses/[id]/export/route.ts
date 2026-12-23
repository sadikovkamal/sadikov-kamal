import { getCurrentUser } from "@/lib/auth";
import { exportCourse } from "@/lib/courses/import/export";
import { zipStream } from "@/lib/export/zip-stream";

export const dynamic = "force-dynamic";

/** GET /api/admin/courses/<id>/export — the course as an importable ZIP. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const fail = (status: number, error: string) =>
    Response.json({ error }, { status, headers: { "Cache-Control": "private, no-store" } });
  const user = await getCurrentUser();
  if (!user) return fail(401, "Tizimga kirilmagan");
  if (!user.isAdmin) return fail(403, "Faqat admin uchun");
  const zip = await exportCourse(user.id, (await params).id);
  if (!zip) return fail(404, "Kurs topilmadi");
  return new Response(zipStream(zip.entries), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zip.filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
