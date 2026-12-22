import "server-only";

import { z } from "zod";
import { getOwnerScope } from "@/lib/auth/scope";

/** Shared by the import routes (/api/admin/import, /api/admin/course-import). */

const uuid = z.string().regex(/^[0-9a-f-]{36}$/i);
const pos = z.number().int().min(0).max(1_000_000);
/** Every step of a staged ZIP import; both importers speak the same steps. */
export const importBody = z.discriminatedUnion("op", [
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

export const importJson = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/** Same-origin only (Server Actions had this built in). */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get("sec-fetch-site") === "same-origin";
}

/** Origin, session and body checks; the Response to send when one fails. */
export async function importRequest<S extends z.ZodType>(
  request: Request,
  body: S
): Promise<{ ownerId: string; req: z.output<S> } | { response: Response }> {
  if (!sameOrigin(request)) return { response: importJson({ error: "Ruxsat yo'q" }, 403) };
  let ownerId: string;
  try {
    ownerId = (await getOwnerScope()).ownerId;
  } catch {
    // getOwnerScope() redirects when signed out.
    return { response: importJson({ error: "Tizimga qayta kiring" }, 401) };
  }
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return { response: importJson({ error: "Noto'g'ri so'rov" }, 400) };
  return { ownerId, req: parsed.data };
}
