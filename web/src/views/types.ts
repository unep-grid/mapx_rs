// SPDX-License-Identifier: GPL-3.0-or-later
// Views at the JSON boundary and inside the app.
//
// `View` is one row of `views_current` as JSON, mirroring docs/schema.md
// "View shape" (columns in camelCase, `data` keys as stored). The importer
// only guarantees the shape of a `data` key when the key exists, and leaves
// some keys unchecked, so every `data` field is `unknown` here: decode.ts
// turns a row into a `ViewItem`, the only shape the panel and the map read.
// types.test.ts ties these names to the documented tables.

import type { RasterSpec } from '../map/raster';
import type { VectorSpec } from '../map/vector-style';

export const VIEW_TYPES = ['vt', 'rt', 'sm', 'cc'] as const;
/** Vector tiles, raster, story map, custom code (`views.type` check). */
export type ViewType = (typeof VIEW_TYPES)[number];

/** Domain `access_groups`. */
export type AccessGroup = 'public' | 'members' | 'publishers' | 'admins' | 'self';

/** `view_versions.data` as stored: any key may be missing or of another shape. */
export interface ViewData {
  title?: unknown;
  abstract?: unknown;
  classes?: unknown;
  collections?: unknown;
  projects?: unknown;
  style?: unknown;
  geometry?: unknown;
  source?: unknown;
  _legacy?: unknown;
}

/** A row of `views_current` as JSON. bigint columns are decimal strings. */
export interface View {
  /** `view_id`: stable view id. */
  id: string;
  /** `id`: version id (legacy `pid`), bigint as a decimal string. */
  versionId: string;
  type: ViewType;
  projectId: string | null;
  /** bigint as a decimal string. */
  editorId: string | null;
  /** `modified_at`, ISO 8601. */
  modifiedAt: string | null;
  readers: AccessGroup[];
  editorGroups: AccessGroup[];
  data: ViewData;
}

/** An i18n text: text by language tag. Only non-blank strings after decoding. */
export type I18nText = Readonly<Record<string, string>>;

/** Spatial extent of a view, WGS 84 degrees, lng1 ≤ lng2 and lat1 ≤ lat2. */
export interface ViewExtent {
  lng1: number;
  lat1: number;
  lng2: number;
  lat2: number;
}

/** A decoded view: what the panel lists and the map draws (decode.ts). */
export interface ViewItem {
  id: string;
  versionId: string;
  type: ViewType;
  /** Empty when the stored title has no usable text (the panel shows the id). */
  title: I18nText;
  /** Collections, strings only, trimmed, blanks dropped. */
  collections: readonly string[];
  /** Null when absent or invalid: no placeholder on the map. */
  extent: ViewExtent | null;
  /** Readable by the public group (`readers` holds `public`). */
  isPublic: boolean;
  /** Vector views: source and style (vector-style.ts); null for the others or without a source. */
  vector: VectorSpec | null;
  /** Raster views: tiles and legend (map/raster.ts); null for the others or without tiles. */
  raster: RasterSpec | null;
}
