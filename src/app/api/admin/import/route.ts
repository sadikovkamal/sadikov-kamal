import { revalidatePath } from "next/cache";
import { importBody, importJson, importRequest } from "@/lib/import/route-helpers";
import {
  createImportUploadUrl,
  finishImport,
  importChunk,
  previewImport,
  resumeImport,
  startImport,
  stopImport,
} from "@/lib/import/ops";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/import — every step of the problems ZIP import.
 *
 * A route, not Server Actions: action IDs change with every build, so a
 * page opened before a deploy gets 409 "Server Action unavailable" for
 * the rest of a long import (seen in production). A URL stays the same
 * across deploys, and the run's state lives in import_batches, so a run
 * simply continues on the new version.
 */
export async function POST(request: Request): Promise<Response> {
  const checked = await importRequest(request, importBody);
  if ("response" in checked) return checked.response;
  const { ownerId, req } = checked;

  switch (req.op) {
    case "upload-url":
      return importJson(await createImportUploadUrl(ownerId));
    case "preview":
      return importJson(await previewImport(ownerId, req.storageKey, req.from));
    case "start": {
      const res = await startImport(ownerId, req.storageKey, req);
      revalidatePath("/admin/imports");
      return importJson(res);
    }
    case "chunk":
      return importJson(await importChunk(ownerId, req.batchId, req.from));
    case "stop":
      await stopImport(ownerId, req.batchId, req.reason);
      revalidatePath("/admin/imports");
      return importJson({ success: true });
    case "resume":
      return importJson(await resumeImport(ownerId, req.batchId));
    case "finish": {
      const res = await finishImport(ownerId, req.batchId);
      // Problem counts per source / topic and the dashboard change too.
      for (const p of ["/admin/problems", "/admin/sources", "/admin/topics", "/admin", "/admin/imports"]) {
        revalidatePath(p);
      }
      return importJson(res);
    }
  }
}
