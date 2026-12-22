import { revalidatePath } from "next/cache";
import { courseChunk, finishCourses, previewCourses, resumeCourses, startCourses } from "@/lib/courses/import/ops";
import { createImportUploadUrl, stopImport } from "@/lib/import/ops";
import { importBody, importJson, importRequest } from "@/lib/import/route-helpers";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/course-import — every step of the course ZIP import. A
 * route, not Server Actions, for the reason given in ../import/route.ts.
 */
export async function POST(request: Request): Promise<Response> {
  const checked = await importRequest(request, importBody);
  if ("response" in checked) return checked.response;
  const { ownerId, req } = checked;

  switch (req.op) {
    case "upload-url":
      return importJson(await createImportUploadUrl(ownerId));
    case "preview":
      return importJson(await previewCourses(ownerId, req.storageKey, req.from));
    case "start": {
      const res = await startCourses(ownerId, req.storageKey, req);
      revalidatePath("/admin/imports");
      return importJson(res);
    }
    case "chunk":
      return importJson(await courseChunk(ownerId, req.batchId, req.from));
    case "stop":
      await stopImport(ownerId, req.batchId, req.reason);
      revalidatePath("/admin/imports");
      return importJson({ success: true });
    case "resume":
      return importJson(await resumeCourses(ownerId, req.batchId));
    case "finish": {
      const res = await finishCourses(ownerId, req.batchId);
      revalidatePath("/admin/courses", "layout");
      for (const p of ["/admin/tests", "/admin", "/admin/imports"]) revalidatePath(p);
      return importJson(res);
    }
  }
}
