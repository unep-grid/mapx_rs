// SPDX-License-Identifier: GPL-3.0-or-later
// A bounded reader of the zip archives dropped on the map: the central
// directory (bounded loops, a cap on entries), then only the members asked
// for, inflated as a stream within a byte budget. A zip bomb, a damaged
// archive or an archive of thousands of members stops early.

/** Members read at most. */
export const ZIP_MAX_ENTRIES = 1000;

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  size: number;
  offset: number;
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
  if (cdOffset + cdSize > eocd) throw new ZipError('bad central directory');
  const entries: ZipEntry[] = [];
  const decoder = new TextDecoder();
  let at = cdOffset;
  for (let n = 0; n < count; n++) {
    if (at + 46 > eocd || u32(d, at) !== 0x02014b50) throw new ZipError('bad central directory');
    const method = u16(d, at + 10);
    const compressedSize = u32(d, at + 20);
    const size = u32(d, at + 24);
    const nameLength = u16(d, at + 28);
    const extraLength = u16(d, at + 30);
    const commentLength = u16(d, at + 32);
    const offset = u32(d, at + 42);
    if (at + 46 + nameLength > eocd) throw new ZipError('bad central directory');
    // Zip64 is not read (no 4 GiB members here).
    if (compressedSize === 0xffffffff || size === 0xffffffff || offset === 0xffffffff) throw new ZipError('zip64');
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, method, compressedSize, size, offset });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** The content of `entry`, at most `budget` bytes once inflated (stored or deflated members). */
export async function zipRead(bytes: Uint8Array, entry: ZipEntry, budget: number): Promise<Uint8Array> {
  if (entry.size > budget) throw new ZipError('too large');
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = entry.offset;
  if (at + 30 > bytes.length || u32(d, at) !== 0x04034b50) throw new ZipError('bad member');
  const start = at + 30 + u16(d, at + 26) + u16(d, at + 28);
  const end = start + entry.compressedSize;
  if (end > bytes.length) throw new ZipError('bad member');
  const data = bytes.subarray(start, end);
  if (entry.method === 0) {
    if (data.byteLength > budget) throw new ZipError('too large');
    return data;
  }
  if (entry.method !== 8) throw new ZipError('unsupported compression');
  // Inflated as a stream, counted: a member that says less than it holds stops at the budget.
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(controller) {
      // A copy of the compressed member (its own buffer, as the stream types want).
      controller.enqueue(new Uint8Array(data));
      controller.close();
    },
  });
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
  return out;
}
