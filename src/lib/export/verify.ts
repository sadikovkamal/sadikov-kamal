import type JSZip from "jszip";
import { assertNoStorageRefs, ExportIntegrityError } from "./format";

/** Same name as EXPORT_ERROR_FILE in ./problems (server-only module). */
const ERROR_FILE = "_EKSPORT_XATO.txt";

/**
 * Last check of a downloaded problems_NN.zip, run where the ZIP is put
 * together (the admin page's all-in-one ZIP, the CLI, the smokes): the
 * part holds exactly the planned problems and image files, and no `.md`
 * still points at storage (`](r2:`). Throws ExportIntegrityError, which
 * stops the export.
 */
export async function verifyPartZip(
  zip: JSZip,
  expected: { file: string; problems: number; images: number }
): Promise<{ problems: number; images: number }> {
  const failed = zip.file(ERROR_FILE);
  if (failed) throw new ExportIntegrityError(`${expected.file}: ${(await failed.async("string")).trim()}`);
  const files = Object.values(zip.files).filter((f) => !f.dir);
  const md = files.filter((f) => /^problems\/[^/]+\.md$/.test(f.name));
  const images = files.filter((f) => /^images\/[^/]+$/.test(f.name));
  for (const f of md) assertNoStorageRefs(`${expected.file}/${f.name}`, await f.async("string"));
  if (md.length !== expected.problems) {
    throw new ExportIntegrityError(`${expected.file}: ${md.length} ta masala, rejada ${expected.problems} ta — eksport to'xtatildi`);
  }
  if (images.length !== expected.images) {
    throw new ExportIntegrityError(`${expected.file}: ${images.length} ta rasm fayli, rejada ${expected.images} ta — eksport to'xtatildi`);
  }
  return { problems: md.length, images: images.length };
}
