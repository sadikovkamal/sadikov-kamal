import JSZip from "jszip";

/**
 * True when a ZIP container (an XLSX is one) unpacks to at most
 * `maxBytes` across at most `maxEntries` files. Run it before handing an
 * upload to a library that inflates everything in memory (exceljs): a
 * 2 MB file can otherwise expand to hundreds of MB and take the Worker
 * isolate down.
 *
 * Declared sizes in the central directory are untrusted, so they only
 * serve as a fast pre-check; every entry is then inflated as a stream
 * and counted, stopping at the first byte past the budget. Returns false
 * for anything that isn't a readable ZIP.
 */
export async function zipUnpacksWithin(
  bytes: Uint8Array,
  maxBytes: number,
  maxEntries = 2000
): Promise<boolean> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    return false;
  }
  const entries = Object.values(zip.files).filter((f) => !f.dir);
  if (entries.length > maxEntries) return false;
  const declared = entries.reduce(
    (sum, f) =>
      sum +
      ((f as unknown as { _data?: { uncompressedSize?: number } })._data
        ?.uncompressedSize ?? 0),
    0
  );
  if (declared > maxBytes) return false;

  let left = maxBytes;
  for (const entry of entries) {
    const size = await new Promise<number | null>((resolve) => {
      let seen = 0;
      // internalStream is documented JSZip API but missing from its .d.ts.
      const stream = (
        entry as unknown as {
          internalStream(type: "uint8array"): JSZip.JSZipStreamHelper<Uint8Array>;
        }
      ).internalStream("uint8array");
      stream
        .on("data", (chunk) => {
          seen += chunk.byteLength;
          if (seen > left) {
            stream.pause();
            resolve(null);
          }
        })
        .on("error", () => resolve(null))
        .on("end", () => resolve(seen))
        .resume();
    });
    if (size === null) return false;
    left -= size;
  }
  return true;
}
