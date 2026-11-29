// SPDX-License-Identifier: GPL-3.0-or-later
// JSON rows of `views_current` → ViewItem (docs/views.md, "Decoding"). The
// importer guarantees a `data` key's shape only when the key exists and does
// not check `title`, `geometry` or `source`, so nothing here trusts the input:
// unusable values become a safe default, never an exception.
import {
  type I18nText,
  type MetadataCheck,
  VIEW_TYPES,
  type ViewExtent,
  type ViewItem,
  type ViewType,
} from './types';
import { decodeRaster } from '../map/raster';
import { decodeVector } from '../map/vector-style';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** BCP 47-like tag: `en`, `it`, `pt-BR`, `zh-Hant`. */
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{1,8})*$/;

/** Text by language tag: string entries with a non-blank text, trimmed. */
export function decodeI18n(value: unknown): I18nText {
  if (!isObject(value)) return {};
  const out: Record<string, string> = {};
  for (const [tag, text] of Object.entries(value)) {
    if (LANGUAGE_TAG.test(tag) && typeof text === 'string' && text.trim()) out[tag] = text.trim();
  }
  return out;
}

/** Strings of an array, trimmed, blanks and other values dropped. */
export function decodeStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => (typeof v === 'string' && v.trim() ? [v.trim()] : []));
}

const inRange = (v: unknown, limit: number): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= limit;

/** `geometry.extent` when it is a valid WGS 84 box, else null. */
export function decodeExtent(geometry: unknown): ViewExtent | null {
  if (!isObject(geometry) || !isObject(geometry.extent)) return null;
  const { lng1, lat1, lng2, lat2 } = geometry.extent;
  if (!inRange(lng1, 180) || !inRange(lng2, 180) || !inRange(lat1, 90) || !inRange(lat2, 90))
    return null;
  if (lng1 > lng2 || lat1 > lat2) return null;
  return { lng1, lat1, lng2, lat2 };
}

/** bigint as JSON: a decimal string (kept exactly) or a safe integer. */
function decodeBigint(value: unknown): string {
  if (typeof value === 'string' && /^\d+$/.test(value)) return value;
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return String(value);
  return '';
}

/** Dictionary keys of the metadata check: anything else is dropped. */
const CHECK_KEY = /^validate_meta_[a-z0-9_]{1,60}$/;

/** `metadataCheck`: null when absent or not an object with a boolean `valid`. */
export function decodeMetadataCheck(value: unknown): MetadataCheck | null {
  if (!isObject(value) || typeof value.valid !== 'boolean') return null;
  const issues = Array.isArray(value.issues)
    ? value.issues.flatMap((i) => {
        if (!isObject(i) || typeof i.test !== 'string' || !CHECK_KEY.test(i.test)) return [];
        const reasons = decodeStrings(i.reasons).filter((r) => CHECK_KEY.test(r));
        return reasons.length > 0 ? [{ test: i.test, reasons }] : [];
      })
    : [];
  return { valid: value.valid, issues };
}

/** One row, or null when it has no usable id or type (it cannot be shown). */
export function decodeView(raw: unknown): ViewItem | null {
  if (!isObject(raw)) return null;
  const { id, type, versionId } = raw;
  if (typeof id !== 'string' || !id.trim()) return null;
  if (!(VIEW_TYPES as readonly unknown[]).includes(type)) return null;
  const data = isObject(raw.data) ? raw.data : {};
  return {
    id,
    versionId: decodeBigint(versionId),
    type: type as ViewType,
    title: decodeI18n(data.title),
    abstract: decodeI18n(data.abstract),
    collections: decodeStrings(data.collections),
    extent: decodeExtent(data.geometry),
    isPublic: Array.isArray(raw.readers) && raw.readers.includes('public'),
    modifiedAt:
      typeof raw.modifiedAt === 'string' && Number.isFinite(Date.parse(raw.modifiedAt))
        ? Date.parse(raw.modifiedAt)
        : null,
    projectId: typeof raw.projectId === 'string' && raw.projectId ? raw.projectId : null,
    editable: raw.editable === true,
    metadataCheck: decodeMetadataCheck(raw.metadataCheck),
    vector: type === 'vt' ? decodeVector(data) : null,
    raster: type === 'rt' ? decodeRaster(data) : null,
  };
}

/** Rows of a list; rows that cannot be shown and repeated ids are dropped. */
export function decodeViews(raw: unknown): ViewItem[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: ViewItem[] = [];
  for (const row of raw) {
    const item = decodeView(row);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
