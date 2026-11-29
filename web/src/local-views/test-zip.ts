// SPDX-License-Identifier: GPL-3.0-or-later
// Zip archives built in tests (never imported by the app).
import { deflateRawSync } from 'node:zlib';

import { crc32 } from './zip';

export interface Member {
  name: string;
  data: Uint8Array;
  /** Stored (0) or deflated (8). */
  method?: 0 | 8;
  /** The size the archive declares (default: the real one). */
  declared?: number;
}

/** A zip archive of `members` (test helper). */
export function makeZip(members: Member[]): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const locals: number[] = [];
  const central: number[] = [];
  const u16 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (out: number[], v: number) =>
    out.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  for (const m of members) {
    const method = m.method ?? 8;
    const body = method === 8 ? new Uint8Array(deflateRawSync(m.data)) : m.data;
    const name = enc.encode(m.name);
    const offset = locals.length;
    const size = m.declared ?? m.data.byteLength;
    const crc = crc32(m.data);
    u32(locals, 0x04034b50);
    u16(locals, 20);
    u16(locals, 0);
    u16(locals, method);
    u32(locals, 0);
    u32(locals, crc);
    u32(locals, body.byteLength);
    u32(locals, size);
    u16(locals, name.length);
    u16(locals, 0);
    locals.push(...name, ...body);
    u32(central, 0x02014b50);
    u16(central, 20);
    u16(central, 20);
    u16(central, 0);
    u16(central, method);
    u32(central, 0);
    u32(central, crc);
    u32(central, body.byteLength);
    u32(central, size);
    u16(central, name.length);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u16(central, 0);
    u32(central, 0);
    u32(central, offset);
    central.push(...name);
  }
  const eocd: number[] = [];
  u32(eocd, 0x06054b50);
  u16(eocd, 0);
  u16(eocd, 0);
  u16(eocd, members.length);
  u16(eocd, members.length);
  u32(eocd, central.length);
  u32(eocd, locals.length);
  u16(eocd, 0);
  return new Uint8Array([...locals, ...central, ...eocd]);
}
