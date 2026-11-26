// SPDX-License-Identifier: GPL-3.0-or-later
// A view as the app reads it: one row of `views_current`, mirroring
// docs/schema.md "View shape" (columns in camelCase, `data` keys as stored).
// types.test.ts ties these names to that table.
import type { Language } from '@/i18n/languages';

export const VIEW_TYPES = ['vt', 'rt', 'sm', 'cc'] as const;
/** Vector tiles, raster, story map, custom code (`views.type` check). */
export type ViewType = (typeof VIEW_TYPES)[number];

/** Domain `access_groups`. */
export type AccessGroup = 'public' | 'members' | 'publishers' | 'admins' | 'self';

/** An i18n object of the `data` document: text by language, any subset. */
export type I18nText = Partial<Record<Language, string>>;

/** Legacy spatial extent of a view (`data.geometry.extent`), WGS 84 degrees. */
export interface ViewExtent {
  lng1: number;
  lat1: number;
  lng2: number;
  lat2: number;
}

/** `view_versions.data`, the keys read so far (docs/schema.md). */
export interface ViewData {
  title: I18nText;
  abstract: I18nText;
  classes: string[];
  collections: string[];
  projects: string[];
  style?: Record<string, unknown>;
  geometry?: { type?: string; extent?: ViewExtent };
  source?: Record<string, unknown>;
  _legacy?: Record<string, unknown>;
}

/** A row of `views_current`. */
export interface View {
  /** `view_id`: stable view id. */
  id: string;
  /** `id`: version id (legacy `pid`). */
  versionId: number;
  type: ViewType;
  projectId: string | null;
  editorId: number | null;
  /** `modified_at`, ISO 8601. */
  modifiedAt: string | null;
  readers: AccessGroup[];
  editorGroups: AccessGroup[];
  data: ViewData;
}
