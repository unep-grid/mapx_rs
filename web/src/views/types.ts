// SPDX-License-Identifier: GPL-3.0-or-later
// Views at the JSON boundary and inside the app.
//
// `View` is one row of `views_current` as JSON, mirroring docs/schema.md
// "View shape" (columns in camelCase, `data` keys as stored). The importer
// only guarantees the shape of a `data` key when the key exists, and leaves
// some keys unchecked, so every `data` field is `unknown` here: decode.ts
// turns a row into a `ViewItem`, the only shape the panel and the map read.
// types.test.ts ties these names to the documented tables.

import type { LocalSummary } from '../local-views/types';
import type { DashboardSpec } from '../dashboard/widgets';
import type { CogStyle } from '../map/cog-style';
import type { RasterSpec } from '../map/raster';
import type { VectorSpec } from '../map/vector-style';
import type { ZartiglSpec } from '../zartigl/spec';

export const VIEW_TYPES = ['vt', 'rt', 'sm', 'cc', 'vp', 'vr', 'vz'] as const;
/** Vector tiles, raster, story map, custom code, PMTiles, hosted raster, zartigl (`views.type` check). */
export type ViewType = (typeof VIEW_TYPES)[number];

/** What the list shows: the stored types, and local GeoJSON views (legacy `gj`, in this browser only). */
export const ITEM_TYPES = [...VIEW_TYPES, 'gj'] as const;
export type ItemType = (typeof ITEM_TYPES)[number];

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

/** One failed (or noted) test of the metadata check: dictionary keys. */
export interface MetadataIssue {
  test: string;
  reasons: readonly string[];
}

/** The check of the source metadata of a public view (API `metadataCheck`). */
export interface MetadataCheck {
  valid: boolean;
  issues: readonly MetadataIssue[];
}

/** A decoded view: what the panel lists and the map draws (decode.ts). */
export interface ViewItem {
  id: string;
  versionId: string;
  type: ItemType;
  /** Empty when the stored title has no usable text (the panel shows the id). */
  title: I18nText;
  /** Description (`data.abstract`) by language; absent or unusable: none. */
  abstract?: I18nText;
  /** Collections, strings only, trimmed, blanks dropped. */
  collections: readonly string[];
  /** Null when absent or invalid: no placeholder on the map. */
  extent: ViewExtent | null;
  /** Readable by the public group (`readers` holds `public`). */
  isPublic: boolean;
  /** Last modification, ms since the epoch; null when absent or invalid. */
  modifiedAt: number | null;
  /** Its project; null when unknown (fixtures). Another project than the open one: shared. */
  projectId: string | null;
  /** The caller edits it (API `editable`). */
  editable: boolean;
  /** Public vector, raster and custom code views: the check of their source metadata. */
  metadataCheck: MetadataCheck | null;
  /** Vector views: source and style (vector-style.ts); null for the others or without a source. */
  vector: VectorSpec | null;
  /** Raster views: tiles and legend (map/raster.ts); null for the others or without tiles. */
  raster: RasterSpec | null;
  /** PMTiles views: the tiles of the archive and the layer drawn (view-types/vp.ts). */
  hosted?: HostedSpec | null;
  /** Hosted raster views: the style of the COG (map/cog-style.ts). */
  cog?: CogStyle | null;
  /** Hosted raster views: native max zoom of the COG (`source.zoom`), so MapLibre overzooms cleanly. */
  cogMaxZoom?: number | null;
  /** Zartigl views: the layer and its settings (zartigl/spec.ts); null before a layer is chosen. */
  zartigl?: ZartiglSpec | null;
  /** Its stored dashboard (dashboard/legacy.ts); null without one. */
  dashboard?: DashboardSpec | null;
  /** Added from the catalog for the session (legacy temporary view): not in the project, not in its list state. */
  temporary?: boolean;
  /** A file dropped on the map (type `gj`): kept in this browser for the project, not in its list state. */
  local?: LocalView;
}

/** A hosted archive (`vp`): its tile type (`mvt`, `png`, `webp`…) and, vector, the layer drawn. */
export interface HostedSpec {
  tileType: string;
  layer: string | null;
}

/** The data of a local view (local-views/). */
export interface LocalView extends LocalSummary {
  filename: string;
  /** When it was added, ms since the epoch. */
  addedAt: number;
}
