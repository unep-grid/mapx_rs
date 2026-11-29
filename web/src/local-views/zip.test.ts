// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { makeZip } from './test-zip';
import { crc32, ZIP_MAX_ENTRIES, zipEntries, zipRead } from './zip';

const text = (s: string) => new TextEncoder().encode(s);
const at = <T>(list: readonly T[], i: number): T => {
  const v = list[i];
  if (v === undefined) throw new Error(`no item ${i}`);
  return v;
};

describe('zip reader', () => {
  it('lists members and reads stored and deflated ones', async () => {
    const zip = makeZip([
      { name: 'a.txt', data: text('hello'), method: 0 },
      { name: 'b.txt', data: text('world world world') },
    ]);
    const entries = zipEntries(zip);
    expect(entries.map((e) => e.name)).toEqual(['a.txt', 'b.txt']);
    expect(new TextDecoder().decode(await zipRead(zip, at(entries, 0), 100))).toBe('hello');
    expect(new TextDecoder().decode(await zipRead(zip, at(entries, 1), 100))).toBe(
      'world world world',
    );
  });

  it('stops a member that inflates past the budget, even one that declares less (a zip bomb)', async () => {
    const zip = makeZip([{ name: 'bomb.shp', data: new Uint8Array(1_000_000), declared: 10 }]);
    await expect(zipRead(zip, at(zipEntries(zip), 0), 64 * 1024)).rejects.toThrow('too large');
    const honest = makeZip([{ name: 'big.shp', data: new Uint8Array(1_000_000) }]);
    await expect(zipRead(honest, at(zipEntries(honest), 0), 64 * 1024)).rejects.toThrow(
      'too large',
    );
  });

  it('refuses a member whose bytes do not match its CRC or length', async () => {
    const zip = makeZip([{ name: 'a.dbf', data: text('attribute value'), method: 0 }]);
    const entry = at(zipEntries(zip), 0);
    await expect(zipRead(zip, entry, 100)).resolves.toBeDefined();
    const damaged = zip.slice();
    const pos = 30 + 'a.dbf'.length + 3;
    damaged[pos] = (damaged[pos] ?? 0) ^ 0xff;
    await expect(zipRead(damaged, entry, 100)).rejects.toThrow('bad member');
    expect(crc32(text('The quick brown fox jumps over the lazy dog'))).toBe(0x414fa339);
  });

  it('refuses a member whose data runs into the central directory', async () => {
    const zip = makeZip([{ name: 'a.dbf', data: text('attribute value'), method: 0 }]);
    const entry = at(zipEntries(zip), 0);
    await expect(
      zipRead(zip, { ...entry, compressedSize: entry.compressedSize + 10 }, 1000),
    ).rejects.toThrow('bad member');
  });

  it('refuses damaged archives and too many members, without looping', () => {
    const zip = makeZip([{ name: 'a.txt', data: text('hello') }]);
    expect(() => zipEntries(zip.subarray(0, zip.length - 5))).toThrow();
    expect(() => zipEntries(text('not a zip at all'))).toThrow('not a zip');
    expect(() => zipEntries(new Uint8Array(0))).toThrow();
    const many = makeZip(
      Array.from({ length: ZIP_MAX_ENTRIES + 1 }, (_, i) => ({
        name: `${i}.txt`,
        data: text('x'),
        method: 0 as const,
      })),
    );
    expect(() => zipEntries(many)).toThrow('too many members');
  });
});
