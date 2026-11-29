// SPDX-License-Identifier: GPL-3.0-or-later
// Datasets of the upload manager (legacy `uploader/item.js`): files dropped
// or picked become datasets; a shapefile's parts (`.shp`, `.dbf`, `.shx`,
// `.prj`, `.cpg`) dropped together are one dataset, zipped here (stored, no
// compression) since the API takes one file. Each dataset says what is wrong
// with it before anything is sent.
import { crc32 } from '@/local-views/zip';

/** Formats the server reads (docs/uploads.md), by extension. */
export const UPLOAD_EXTENSIONS = ['gpkg', 'geojson', 'json', 'topojson', 'gml', 'gpx', 'kml', 'sqlite', 'db', 'dxf', 'csv', 'zip'] as const;
const SHAPEFILE_PARTS = ['shp', 'dbf', 'shx', 'prj', 'cpg'] as const;
/** The largest file (MAPX_UPLOAD_MAX_BYTES by default, as legacy). */
export const UPLOAD_MAX_BYTES = 200 * 1024 * 1024;

export type Issue = { code: 'unsupported_format' } | { code: 'too_large' } | { code: 'missing_part'; ext: string };

export interface ItemSource {
  /** The files of the dataset (one, or a shapefile's parts). */
  files: File[];
  /** The name sent (a shapefile becomes `<name>.zip`). */
  filename: string;
  /** Whether the server reads it with coordinates (CSV: a table). */
  spatial: boolean;
  issues: Issue[];
}

const extOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot + 1).toLowerCase();
};
const baseOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? name : name.slice(0, dot);
};

export const titleOf = (filename: string): string => baseOf(filename).trim() || filename;

/** Files as datasets: shapefile parts grouped by name, the others one each. */
export function groupFiles(files: readonly File[]): ItemSource[] {
  const out: ItemSource[] = [];
  const shapefiles = new Map<string, File[]>();
  for (const f of files) {
    const ext = extOf(f.name);
    if ((SHAPEFILE_PARTS as readonly string[]).includes(ext)) {
      const key = baseOf(f.name).toLowerCase();
      shapefiles.set(key, [...(shapefiles.get(key) ?? []), f]);
      continue;
    }
    const issues: Issue[] = [];
    if (!(UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) issues.push({ code: 'unsupported_format' });
    if (f.size > UPLOAD_MAX_BYTES) issues.push({ code: 'too_large' });
    out.push({ files: [f], filename: f.name, spatial: ext !== 'csv', issues });
  }
  for (const parts of shapefiles.values()) {
    const first = parts[0];
    if (!first) continue;
    const has = new Set(parts.map((p) => extOf(p.name)));
    const issues: Issue[] = ['shp', 'dbf', 'shx', 'prj'].filter((e) => !has.has(e)).map((ext) => ({ code: 'missing_part' as const, ext }));
    const size = parts.reduce((n, p) => n + p.size, 0);
    if (size > UPLOAD_MAX_BYTES) issues.push({ code: 'too_large' });
    out.push({ files: parts, filename: `${baseOf(first.name)}.zip`, spatial: true, issues });
  }
  return out;
}

/** Adds files to a dataset (a missing shapefile part dropped on its card). */
export function addParts(item: ItemSource, files: readonly File[]): ItemSource {
  const names = new Set(item.files.map((f) => f.name.toLowerCase()));
  const merged = [...item.files, ...files.filter((f) => !names.has(f.name.toLowerCase()))];
  return groupFiles(merged)[0] ?? item;
}

/** A zip of `files` (stored), for a shapefile's parts. */
export async function zipStored(files: readonly File[]): Promise<Blob> {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const le = (bytes: number, v: number) => {
    const b = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i++) b[i] = (v >>> (8 * i)) & 0xff;
    return b;
  };
  for (const f of files) {
    const data = new Uint8Array(await f.arrayBuffer());
    const name = enc.encode(f.name);
    const crc = crc32(data);
    const header = [le(4, 0x04034b50), le(2, 20), le(2, 0x0800), le(2, 0), le(4, 0), le(4, crc), le(4, data.byteLength), le(4, data.byteLength), le(2, name.length), le(2, 0), name];
    const cd = [le(4, 0x02014b50), le(2, 20), le(2, 20), le(2, 0x0800), le(2, 0), le(4, 0), le(4, crc), le(4, data.byteLength), le(4, data.byteLength), le(2, name.length), le(2, 0), le(2, 0), le(2, 0), le(2, 0), le(4, 0), le(4, offset), name];
    for (const h of header) {
      parts.push(h as BlobPart);
      offset += h.byteLength;
    }
    parts.push(data as BlobPart);
    offset += data.byteLength;
    central.push(...cd);
  }
  const cdSize = central.reduce((n, c) => n + c.byteLength, 0);
  const end = [le(4, 0x06054b50), le(2, 0), le(2, 0), le(2, files.length), le(2, files.length), le(4, cdSize), le(4, offset), le(2, 0)];
  return new Blob([...parts, ...(central as BlobPart[]), ...(end as BlobPart[])], { type: 'application/zip' });
}

/** What is sent for a dataset: its one file, or its parts zipped. */
export async function payloadOf(item: ItemSource): Promise<Blob> {
  const [only] = item.files;
  return item.files.length === 1 && only ? only : zipStored(item.files);
}
