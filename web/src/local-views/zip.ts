// SPDX-License-Identifier: GPL-3.0-or-later
// A bounded reader of the zip archives dropped on the map: the central
// directory (bounded loops, a cap on members, every record inside the
// directory), then only the members asked for, inflated from small input
// chunks within a byte budget, their length and CRC-32 checked. A zip bomb,
// a damaged archive or an archive of thousands of members stops early.

/** Members read at most. */
export const ZIP_MAX_ENTRIES = 1000;
/** Compressed bytes fed to the inflater at a time (deflate expands 1 KiB to 1 MiB at most). */
const INPUT_CHUNK = 16 * 1024;

export interface ZipEntry {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
  /** Where the central directory starts: member data ends before it. */
  limit: number;
}

export class ZipError extends Error {}

const u16 = (d: DataView, at: number) => d.getUint16(at, true);
const u32 = (d: DataView, at: number) => d.getUint32(at, true);

/** The members listed by the central directory of `bytes`. */
export function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // End of central directory: 22 bytes, followed by at most 65 535 bytes of comment.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (u32(d, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new ZipError('not a zip');
  const count = u16(d, eocd + 10);
  const cdSize = u32(d, eocd + 12);
  const cdOffset = u32(d, eocd + 16);
  if (count > ZIP_MAX_ENTRIES) throw new ZipError('too many members');
  const cdEnd = cdOffset + cdSize;
  if (cdEnd > eocd) throw new ZipError('bad central directory');
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  let at = cdOffset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cdEnd || u32(d, at) !== 0x02014b50) throw new ZipError('bad central directory');
    const method = u16(d, at + 10);
    const crc = u32(d, at + 16);
    const compressedSize = u32(d, at + 20);
    const size = u32(d, at + 24);
    const nameLength = u16(d, at + 28);
    const extraLength = u16(d, at + 30);
    const commentLength = u16(d, at + 32);
    const offset = u32(d, at + 42);
    const next = at + 46 + nameLength + extraLength + commentLength;
    if (next > cdEnd) throw new ZipError('bad central directory');
    // Zip64 is not read (no 4 GiB members here).
    if (compressedSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff)
      throw new ZipError('zip64');
    // Member data lies before the directory.
    if (offset + 30 + compressedSize > cdOffset) throw new ZipError('bad member');
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, method, crc, compressedSize, size, offset, limit: cdOffset });
    at = next;
  }
  return entries;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (zip) carried over chunks: start with `0xffffffff`, end with `crc32End`. */
export function crc32Update(crc: number, data: Uint8Array): number {
  let c = crc;
  for (const byte of data) c = (CRC_TABLE[(c ^ byte) & 0xff] as number) ^ (c >>> 8);
  return c;
}
export const crc32End = (crc: number): number => (crc ^ 0xffffffff) >>> 0;

/** CRC-32 (zip). */
export const crc32 = (data: Uint8Array): number => crc32End(crc32Update(0xffffffff, data));

/** Checks the inflated bytes of `entry`: the declared length and CRC-32. */
function checked(entry: ZipEntry, out: Uint8Array): Uint8Array {
  if (out.byteLength !== entry.size || crc32(out) !== entry.crc) throw new ZipError('bad member');
  return out;
}

/** The content of `entry`, at most `budget` bytes once inflated (stored or deflated members). */
export async function zipRead(
  bytes: Uint8Array,
  entry: ZipEntry,
  budget: number,
): Promise<Uint8Array> {
  if (entry.size > budget) throw new ZipError('too large');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.offset;
  if (at + 30 > bytes.length || u32(d, at) !== 0x04034b50) throw new ZipError('bad member');
  const start = at + 30 + u16(d, at + 26) + u16(d, at + 28);
  const end = start + entry.compressedSize;
  if (end > entry.limit || entry.limit > bytes.length) throw new ZipError('bad member');
  const data = bytes.subarray(start, end);
  if (entry.method === 0) {
    if (data.byteLength > budget) throw new ZipError('too large');
    return checked(entry, data);
  }
  if (entry.method !== 8) throw new ZipError('unsupported compression');
  // Small input chunks, pulled one at a time: the inflater never holds the
  // output of a whole member, and the budget stops a member that says less
  // than it holds.
  let fed = 0;
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>(
    {
      pull(controller) {
        if (fed >= data.byteLength) {
          controller.close();
          return;
        }
        controller.enqueue(new Uint8Array(data.subarray(fed, fed + INPUT_CHUNK)));
        fed += INPUT_CHUNK;
      },
    },
    { highWaterMark: 1 },
  );
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array<ArrayBuffer>>;
    try {
      chunk = await reader.read();
    } catch {
      throw new ZipError('bad member');
    }
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > budget) {
      await reader.cancel().catch(() => {});
      throw new ZipError('too large');
    }
    parts.push(chunk.value);
  }
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.byteLength;
  }
  return checked(entry, out);
}
