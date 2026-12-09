// Shared by the import smokes: an ImageUploader that never reaches R2.
import type { ImageUploader } from "../src/lib/import/execute";

export const stubUpload: ImageUploader = async (bytes, prefix) => ({
  storageKey: `${prefix}/stub${Math.random().toString(36).slice(2, 10)}.png`,
  sizeBytes: bytes.byteLength,
  mimeType: "image/png",
});
