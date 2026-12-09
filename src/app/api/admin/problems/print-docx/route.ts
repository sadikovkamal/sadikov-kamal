import { Packer } from "docx";
import { z } from "zod";

import { getOwnerScope } from "@/lib/auth/scope";
import { buildDocx } from "@/lib/print/docx";
import { fetchImageBytesBatch } from "@/lib/print/r2-fetch";
import { printConfigSchema } from "@/lib/print/types";
import { sniffImageMime } from "@/lib/storage/image-mime";
import { getR2PublicUrlOrEmpty } from "@/lib/storage/r2";
import { tashkentDayKey } from "@/lib/utils";
import { PROBLEM_IMAGE_KEY_RE } from "@/lib/problems/orphans";
import { getProblemsForPrint } from "@/lib/problems/queries";

import { PRINT_LIMIT } from "@/app/admin/problems/_constants";

/**
 * POST /api/admin/problems/print-docx
 *
 * Generates a .docx worksheet for the given ordered problem IDs and
 * returns the binary payload directly. Replaces the prior
 * `generatePrintDocxAction` server action so we are no longer constrained
 * by the server-action response budget — a 25-problem
 * bundle with embedded images can easily exceed that, and exceeding the
 * budget made the whole call fail with a generic "Hujjat tayyorlashda
 * xatolik" message because the binary was being shipped back through the
 * server-action multipart envelope.
 *
 * Auth: `getOwnerScope()` mirrors the action's gate exactly. No public
 * exposure — the worksheet may reveal problems that haven't been
 * published yet.
 *
 * Errors come back as `application/json` so the dialog can display the
 * server-reported reason. Success comes back as the docx bytes plus the
 * generated filename via Content-Disposition; image-fetch failure
 * counts piggy-back on a custom `X-Print-Failed-Images` header so the
 * dialog can still surface the "n ta rasm yuklanmadi" banner.
 */

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// Input schema — kept in lockstep with the legacy action's schema so old
// clients (cached JS) don't quietly send a body the server can't read.
// ---------------------------------------------------------------------------

// Print is the heaviest bulk action — see `_constants.ts` for why this
// is intentionally lower than `BULK_OP_LIMIT`.
const idsSchema = z
  .array(z.string().uuid())
  .min(1)
  .max(PRINT_LIMIT);

const bodySchema = z
  .object({
    orderedIds: idsSchema,
    config: printConfigSchema,
  })
  .strict();

function jsonError(status: number, error: string): Response {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export async function POST(request: Request): Promise<Response> {
  let ownerId: string;
  try {
    ({ ownerId } = await getOwnerScope());
  } catch {
    // getOwnerScope() throws/redirects for unauthenticated users — convert
    // the exception into a plain 401 so a fetch caller sees something
    // sensible. (The dialog should never hit this path because the page
    // itself is admin-only, but defence in depth.)
    return jsonError(401, "Tizimga kirilmagan");
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError(400, "Noto'g'ri so'rov tanasi");
  }

  const parsed = bodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(400, "Noto'g'ri so'rov");
  }

  try {
    const problems = await getProblemsForPrint(ownerId, parsed.data.orderedIds);
    if (problems.length === 0) {
      return jsonError(404, "Hech qanday masala topilmadi");
    }

    // Collect every referenced storage key. `fetchImageBytesBatch`
    // de-duplicates internally so we don't waste R2 round-trips on
    // problems that share an image.
    const withSolutions = parsed.data.config.solutions !== "none";
    const allImages = problems.flatMap((p) => [
      ...p.images,
      ...(withSolutions ? p.solutions.flatMap((s) => s.images) : []),
    ]);
    // Bodies can reference images no table row tracks (imported solution
    // images, a ref pasted from another problem). Bodies arrive with
    // `r2:` refs already resolved to `<base>/<key>`, so pick those up too
    // — otherwise they print as "[rasm yuklanmadi]".
    const base = getR2PublicUrlOrEmpty();
    if (base) {
      const known = new Set(allImages.map((img) => img.url));
      const bodies = problems.flatMap((p) => [
        p.bodyMd,
        ...(withSolutions ? p.solutions.map((s) => s.bodyMd) : []),
      ]);
      for (const md of bodies) {
        for (const m of md.matchAll(/\]\(\s*([^)\s]+)/g)) {
          const url = m[1]!;
          if (!url.startsWith(`${base}/`) || known.has(url)) continue;
          const storageKey = url.slice(base.length + 1);
          if (!PROBLEM_IMAGE_KEY_RE.test(storageKey)) continue;
          known.add(url);
          allImages.push({ storageKey, url, altText: null });
        }
      }
    }
    const storageKeys = allImages.map((img) => img.storageKey);
    const batchResult = await fetchImageBytesBatch(storageKeys);

    // Re-key by URL (the markdown references images by URL). Bytes are
    // sniffed, not trusted: uploads only admit png/jpg/gif, which docx
    // embeds natively; anything else becomes a placeholder.
    const imagesByUrl = new Map<string, { bytes: Uint8Array; mime: string }>();
    let unsupportedImages = 0;
    for (const img of allImages) {
      const bytes = batchResult.results.get(img.storageKey);
      if (!bytes) continue;
      const mime = sniffImageMime(bytes);
      if (!mime) {
        unsupportedImages += 1;
        continue;
      }
      imagesByUrl.set(img.url, { bytes, mime });
    }

    const failedImages = batchResult.failures.size + unsupportedImages;

    const doc = buildDocx(problems, parsed.data.config, imagesByUrl);
    const body = await Packer.toArrayBuffer(doc);
    const filename = `masalalar-${tashkentDayKey(new Date())}.docx`;

    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(body.byteLength),
        "Cache-Control": "private, no-store",
        "X-Print-Filename": filename,
        "X-Print-Failed-Images": String(failedImages),
      },
    });
  } catch (err) {
    // Log the actual error so it shows up in the runtime logs — the
    // user-facing message stays generic to avoid leaking internals.
    console.error("[print-docx] generation failed", err);
    return jsonError(500, "Hujjat tayyorlashda xatolik");
  }
}
