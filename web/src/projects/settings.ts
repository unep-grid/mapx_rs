// SPDX-License-Identifier: GPL-3.0-or-later
// Project settings (docs/projects.md, "Settings"): read and saved by admins.
// The answer is decoded defensively; the form edits a `Draft` of strings and
// booleans, turned back into the API body on save. The API validates; the
// form only maps its field errors to messages.
import { LANGUAGES } from '@/i18n/languages';

/** ISO 19115 topic categories (legacy project themes). */
export const TOPICS = [
  'biota',
  'boundaries',
  'farming',
  'climatologyMeteorologyAtmosphere',
  'economy',
  'elevation',
  'environment',
  'geoscientificInformation',
  'health',
  'imageryBaseMapsEarthCover',
  'intelligenceMilitary',
  'inlandWaters',
  'location',
  'oceans',
  'planningCadastre',
  'society',
  'structure',
  'transportation',
  'utilitiesCommunication',
] as const;

export const BOUNDARY_TYPES = ['un', 'wmo', 'osm', 'none'] as const;
export type BoundaryType = (typeof BOUNDARY_TYPES)[number];
export const PROJECTIONS = ['mercator', 'globe'] as const;
export type ProjectionName = (typeof PROJECTIONS)[number];

/** Numeric fields of the initial map position, in form order. */
export const POSITION_KEYS = ['z', 'lat', 'lng', 'pitch', 'bearing', 'n', 's', 'e', 'w'] as const;
export type PositionKey = (typeof POSITION_KEYS)[number];
/** Required when the map fits or keeps to the extent. */
const EXTENT_KEYS: readonly PositionKey[] = ['n', 's', 'e', 'w'];

/** What the form edits: texts by language, numbers as typed. */
export interface Draft {
  title: Record<string, string>;
  description: Record<string, string>;
  topics: string[];
  alias: string;
  orgName: string;
  orgContactName: string;
  orgContactEmail: string;
  termsOfUse: string;
  /** Empty: the app default. */
  theme: string;
  countries: string[];
  position: Record<PositionKey, string>;
  fitToBounds: boolean;
  useMaxBounds: boolean;
  projection: ProjectionName;
  disableGlobe: boolean;
  boundaryType: BoundaryType;
  isPublic: boolean;
  allowJoin: boolean;
  /** Version token of the next save. */
  modifiedAt: string | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const texts = (v: unknown): Record<string, string> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    : {};
const num = (v: unknown): string => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  list.find((x) => x === v) ?? fallback;

/** The API answer as a draft, or null when it is not a settings object. */
export function decodeSettings(raw: unknown): Draft | null {
  if (!isObject(raw) || typeof raw.id !== 'string') return null;
  const pos = isObject(raw.mapPosition) ? raw.mapPosition : {};
  const proj = isObject(raw.mapProjection) ? raw.mapProjection : {};
  return {
    title: texts(raw.title),
    description: texts(raw.description),
    topics: strings(raw.topics),
    alias: text(raw.alias),
    orgName: text(raw.orgName),
    orgContactName: text(raw.orgContactName),
    orgContactEmail: text(raw.orgContactEmail),
    termsOfUse: text(raw.termsOfUse),
    theme: text(raw.theme),
    countries: strings(raw.countries),
    // One legacy project stores `zoom` instead of `z`.
    position: Object.fromEntries(
      POSITION_KEYS.map((k) => [k, num(k === 'z' ? (pos.z ?? pos.zoom) : pos[k])]),
    ) as Record<PositionKey, string>,
    fitToBounds: pos.fitToBounds === true,
    useMaxBounds: pos.useMaxBounds === true,
    projection: oneOf(PROJECTIONS, proj.name, 'mercator'),
    disableGlobe: proj.disableGlobe === true,
    boundaryType: oneOf(BOUNDARY_TYPES, raw.mapBoundaryType, 'un'),
    isPublic: raw.isPublic === true,
    allowJoin: raw.allowJoin === true,
    modifiedAt: typeof raw.modifiedAt === 'string' ? raw.modifiedAt : null,
  };
}

/** Field errors found before asking the API: numbers that do not parse, an extent missing where it is used. */
export function localErrors(d: Draft): Record<string, string> {
  const errors: Record<string, string> = {};
  const extentUsed = d.fitToBounds || d.useMaxBounds;
  for (const k of POSITION_KEYS) {
    const raw = d.position[k].trim();
    if (raw === '') {
      if (extentUsed && EXTENT_KEYS.includes(k)) errors[`mapPosition.${k}`] = 'required';
    } else if (!Number.isFinite(Number(raw))) errors[`mapPosition.${k}`] = 'invalid';
  }
  return errors;
}

/** The API body of a draft (call after `localErrors` is empty); `language`: the editor's, whose texts are required too. */
export function toBody(d: Draft, language = 'en'): Record<string, unknown> {
  const any =
    d.fitToBounds || d.useMaxBounds || POSITION_KEYS.some((k) => d.position[k].trim() !== '');
  const position: Record<string, unknown> = {
    fitToBounds: d.fitToBounds,
    useMaxBounds: d.useMaxBounds,
  };
  for (const k of POSITION_KEYS) {
    const raw = d.position[k].trim();
    if (raw !== '') position[k] = Number(raw);
  }
  return {
    title: d.title,
    description: d.description,
    topics: d.topics,
    alias: d.alias,
    orgName: d.orgName,
    orgContactName: d.orgContactName,
    orgContactEmail: d.orgContactEmail,
    termsOfUse: d.termsOfUse,
    theme: d.theme,
    countries: d.countries,
    mapPosition: any ? position : null,
    mapProjection: { name: d.projection, disableGlobe: d.disableGlobe },
    mapBoundaryType: d.boundaryType,
    isPublic: d.isPublic,
    allowJoin: d.allowJoin,
    modifiedAt: d.modifiedAt,
    language,
  };
}

/** Message key of an API field error (`title.en` + `taken`). */
export function errorKey(field: string, code: string): string {
  const [head] = field.split('.');
  if (code === 'unknown_language') return 'app_field_unknown_language';
  if (head === 'title')
    return code === 'required'
      ? 'error_title_short'
      : code === 'too_long'
        ? 'error_title_long'
        : code === 'taken'
          ? 'error_title_exists'
          : 'app_field_invalid';
  if (head === 'description')
    return code === 'required'
      ? 'error_description_short'
      : code === 'too_long'
        ? 'error_description_long'
        : 'app_field_invalid';
  if (head === 'alias') return 'error_project_alias_not_valid';
  if (code === 'default_must_be_public') return 'error_project_default_not_public';
  if (code === 'required') return 'app_field_required';
  return 'app_field_invalid';
}

export type SaveResult =
  | { ok: true; settings: Draft }
  | { ok: false; error: 'invalid'; fields: Record<string, string> }
  | { ok: false; error: 'conflict' | 'failed' };

export interface SettingsApi {
  /** Null when the caller may not read them or they failed to load. */
  get(id: string): Promise<Draft | null>;
  save(id: string, draft: Draft, language?: string): Promise<SaveResult>;
}

export function createSettingsApi(fetchFn: typeof fetch = (...a) => fetch(...a)): SettingsApi {
  const url = (id: string) => `/api/projects/${encodeURIComponent(id)}/settings`;
  return {
    async get(id) {
      try {
        const res = await fetchFn(url(id), { credentials: 'same-origin' });
        return res.ok ? decodeSettings(await res.json()) : null;
      } catch {
        return null;
      }
    },
    async save(id, draft, language) {
      try {
        const res = await fetchFn(url(id), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(toBody(draft, language)),
        });
        const body: unknown = await res.json().catch(() => null);
        if (res.ok) {
          const settings = decodeSettings(body);
          return settings ? { ok: true, settings } : { ok: false, error: 'failed' };
        }
        if (res.status === 409) return { ok: false, error: 'conflict' };
        if (res.status === 422 && isObject(body) && isObject(body.fields)) {
          return { ok: false, error: 'invalid', fields: texts(body.fields) };
        }
        return { ok: false, error: 'failed' };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
  };
}

/** Languages in the order the form shows them: English, the interface language, then the others. */
export function formLanguages(current: string): { main: string[]; other: string[] } {
  const main = current === 'en' ? ['en'] : ['en', current];
  return { main, other: LANGUAGES.filter((l) => !main.includes(l)) };
}
