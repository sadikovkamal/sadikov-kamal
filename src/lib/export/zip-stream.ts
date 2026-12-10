/**
 * Minimal streaming ZIP writer (STORE only, no ZIP64) for the temporary
 * export (./config.ts). A Worker has 128 MB: building a 20 MB part with
 * JSZip keeps the images, JSZip's copies and the finished archive in
 * memory at once and the isolate is killed (HTTP 503). Here each entry is
 * written as soon as its bytes arrive and then dropped, so memory stays
 * at about one image plus the small central directory.
 *
 * Entries are stored uncompressed: images are already compressed and the
 * markdown is small. Names are UTF-8 (general purpose flag bit 11).
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** MS-DOS time/date of `d` (local fields of a UTC+5 clock, like the rest of the export). */
function dosDateTime(d: Date): { time: number; date: number } {
  const t = new Date(d.getTime() + 5 * 60 * 60 * 1000);
  return {
    time: (t.getUTCHours() << 11) | (t.getUTCMinutes() << 5) | Math.floor(t.getUTCSeconds() / 2),
    date: ((t.getUTCFullYear() - 1980) << 9) | ((t.getUTCMonth() + 1) << 5) | t.getUTCDate(),
  };
}

const MAX_32 = 0xffffffff;

/**
 * Turn an async sequence of entries into a ZIP byte stream. The source is
 * pulled one entry at a time (back-pressure: nothing is fetched ahead of
 * what the client reads, beyond the caller's own look-ahead).
 */
export function zipStream(entries: AsyncIterable<ZipEntry>, now = new Date()): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(now);
  const it = entries[Symbol.asyncIterator]();
  const central: Uint8Array[] = [];
  let offset = 0;
  let count = 0;
  let done = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (done) return;
      const next = await it.next();
      if (!next.done) {
        const { name, data } = next.value;
        const nameBytes = enc.encode(name);
        const crc = crc32(data);
        if (data.length >= MAX_32 || offset >= MAX_32) throw new Error("zipStream: ZIP64 not supported");

        const local = new Uint8Array(30 + nameBytes.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true); // version needed
        lv.setUint16(6, 0x0800, true); // UTF-8 names
        lv.setUint16(8, 0, true); // STORE
        lv.setUint16(10, time, true);
        lv.setUint16(12, date, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, data.length, true);
        lv.setUint32(22, data.length, true);
        lv.setUint16(26, nameBytes.length, true);
        lv.setUint16(28, 0, true);
        local.set(nameBytes, 30);

        const cd = new Uint8Array(46 + nameBytes.length);
        const cv = new DataView(cd.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true); // version made by
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, time, true);
        cv.setUint16(14, date, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, data.length, true);
        cv.setUint32(24, data.length, true);
        cv.setUint16(28, nameBytes.length, true);
        cv.setUint32(42, offset, true);
        cd.set(nameBytes, 46);
        central.push(cd);

        controller.enqueue(local);
        if (data.length) controller.enqueue(data);
        offset += local.length + data.length;
        count++;
        return;
      }

      done = true;
      const cdSize = central.reduce((s, c) => s + c.length, 0);
      for (const c of central) controller.enqueue(c);
      const end = new Uint8Array(22);
      const ev = new DataView(end.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, count, true);
      ev.setUint16(10, count, true);
      ev.setUint32(12, cdSize, true);
      ev.setUint32(16, offset, true);
      controller.enqueue(end);
      controller.close();
    },
    async cancel() {
      await it.return?.();
    },
  });
}

/** Read a whole stream into one array (CLI and smokes). */
export async function streamToBytes(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
