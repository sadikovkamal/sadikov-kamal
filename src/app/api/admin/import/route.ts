import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getOwnerScope } from "@/lib/auth/scope";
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
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);
const pos = z.number().int().min(0).max(1_000_000);
const body = z.discriminatedUnion("op", [
  z.object({ op: z.literal("upload-url") }),
  z.object({ op: z.literal("preview"), storageKey: z.string().max(200), from: pos }),
  z.object({
    op: z.literal("start"),
    storageKey: z.string().max(200),
    mode: z.enum(["all", "skip"]),
    filename: z.string().max(255).optional(),
    bundleSha: z.string().regex(/^[0-9a-f]{64}$/),
  }),
  z.object({ op: z.literal("chunk"), batchId: uuid, from: pos }),
  z.object({ op: z.literal("stop"), batchId: uuid, reason: z.string().max(300) }),
  z.object({ op: z.literal("resume"), batchId: uuid }),
  z.object({ op: z.literal("finish"), batchId: uuid }),
]);

const json = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Same-origin only (Server Actions had this built in). */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

export async function POST(request: Request): Promise<Response> {
  if (!sameOrigin(request)) return json({ error: "Ruxsat yo'q" }, 403);
  let ownerId: string;
  try {
    const scope = await getOwnerScope();
    if (scope.readOnly) return json({ error: "Ko'rish rejimida import qilib bo'lmaydi" }, 403);
    ownerId = scope.ownerId;
  } catch {
    // getOwnerScope() redirects when signed out / not a teacher.
    return json({ error: "Tizimga qayta kiring" }, 401);
  }
  let req: z.infer<typeof body>;
  try {
    const parsed = body.safeParse(await request.json());
    if (!parsed.success) return json({ error: "Noto'g'ri so'rov" }, 400);
    req = parsed.data;
  } catch {
    return json({ error: "Noto'g'ri so'rov" }, 400);
  }

  switch (req.op) {
    case "upload-url":
      return json(await createImportUploadUrl(ownerId));
    case "preview":
      return json(await previewImport(ownerId, req.storageKey, req.from));
    case "start": {
      const res = await startImport(ownerId, req.storageKey, req);
      revalidatePath("/admin/imports");
      return json(res);
    }
    case "chunk":
      return json(await importChunk(ownerId, req.batchId, req.from));
    case "stop":
      await stopImport(ownerId, req.batchId, req.reason);
      revalidatePath("/admin/imports");
      return json({ success: true });
    case "resume":
      return json(await resumeImport(ownerId, req.batchId));
    case "finish": {
      const res = await finishImport(ownerId, req.batchId);
      // Problem counts per source / topic and the dashboard change too.
      for (const p of ["/admin/problems", "/admin/sources", "/admin/topics", "/admin", "/admin/imports"]) {
        revalidatePath(p);
      }
      return json(res);
    }
  }
}
