"use server";

import { z } from "zod";
import { requireWriteOwner } from "@/lib/auth/scope";
import {
  uploadFile,
  MAX_SIZE_BYTES,
  type UploadResult,
} from "@/lib/storage/r2";

// Only the folders the editors pass: `problems/draft`, `problems/<id>`, `courses/<id>`,
// `sources/<id|draft>`. No dots, so no `..` traversal.
const schema = z.object({
  prefix: z.string().max(100).regex(/^(problems|sources|courses)\/[A-Za-z0-9_-]+$/),
});

export type UploadActionResult =
  | { success: true; storageKey: string; publicUrl: string; sizeBytes: number; mimeType: string }
  | { success?: false; error: string };

export async function uploadImageAction(
  formData: FormData
): Promise<UploadActionResult> {
  await requireWriteOwner();

  const file = formData.get("file");
  const prefix = formData.get("prefix");

  if (!(file instanceof File)) {
    return { error: "Fayl yuklanmadi" };
  }

  const parsed = schema.safeParse({ prefix });
  if (!parsed.success) {
    return { error: "Noto'g'ri so'rov" };
  }

  try {
    const arrayBuffer = await file.arrayBuffer();
    const result: UploadResult = await uploadFile({
      file: new Uint8Array(arrayBuffer),
      prefix: parsed.data.prefix,
    });
    return {
      success: true,
      storageKey: result.storageKey,
      publicUrl: result.publicUrl,
      sizeBytes: result.sizeBytes,
      mimeType: result.mimeType,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg.startsWith("File too large")) {
      return {
        error: `Fayl juda katta (maksimum ${MAX_SIZE_BYTES / 1024 / 1024} MB)`,
      };
    }
    if (msg.startsWith("File type not allowed")) {
      return { error: "Faqat PNG, JPEG yoki GIF rasm yuklash mumkin" };
    }
    console.error("[upload-image] failed:", e);
    return { error: "Rasmni yuklab bo'lmadi" };
  }
}
