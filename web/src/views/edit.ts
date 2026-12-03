// SPDX-License-Identifier: GPL-3.0-or-later
// The view editor's client (docs/views.md, "Editing a view"): reads what
// the editor needs (`GET .../edit`: the stored view and its current
// choices), searches the choices that can be many (projects, members) as
// the user types, checks a draft as the API does, and saves it (`PUT`)
// with the version it was read at. Answers are decoded defensively; the
// API is the authority.
import type { MessageKey } from '@/i18n/translate';

import { decodeZartigl, type ZartiglSpec } from '../zartigl/spec';
import { type ItemType, VIEW_TYPES } from './types';

/** Legacy `validation.json`. */
export const TITLE_MAX = 300;
export const ABSTRACT_MAX = 5000;

/** Read access groups, legacy order (`self`: its editors). */
export const READER_GROUPS = ['self', 'public', 'members', 'publishers', 'admins'] as const;
/** Edit access groups (`self`: its last editor). */
export const EDITOR_GROUPS = ['self', 'publishers', 'admins'] as const;

/** A project or a user as the pickers show them. */
export interface EditProject {
  id: string;
  /** Empty for a project the caller does not see. */
  title: Record<string, string>;
}

export interface EditUser {
  id: string;
  /** Null: the caller does not see the project's members. */
  email: string | null;
}

/** What the General section edits. */
export interface GeneralDraft {
  title: Record<string, string>;
  abstract: Record<string, string>;
  projects: EditProject[];
  readers: string[];
  editorGroups: string[];
  editors: EditUser[];
}

export interface EditForm {
  id: string;
  type: ItemType;
  versionId: string;
  projectId: string | null;
  /** The keys of the stored document the sections read. */
  data: Record<string, unknown>;
  draft: GeneralDraft;
  /** The source of a vector view (null for the other types). */
  source: SourceDraft | null;
  /** The source of a raster view (null for the other types). */
  raster: RasterDraft | null;
  /** E-mail of the view's author (group `self`), when the caller may see it. */
  author: string | null;
  /** The caller may choose sources (publishers); else they are shown, not changed. */
  pickSources: boolean;
  /** The code of a custom code view (null for the other types). */
  code: CodeDraft | null;
  /** The caller writes code (a developer). */
  writeCode: boolean;
  /** The archive of a `PMTiles` view (null for the other types). */
  hosted: HostedForm | null;
  /** The bands of the COG of a hosted raster view (null for the other types). */
  cog: CogForm | null;
  /** The layer and settings of a 4D cube view (null for the other types; no layer yet: ''). */
  zartigl: ZartiglSpec | null;
}

/** A 4D cube view without a layer yet. */
export const NO_ZARTIGL: ZartiglSpec = {
  layer: '',
  source: 'auto',
  timeRange: null,
  time: null,
  depth: null,
  geoVideo: {},
  style: {},
};

/** The settings to send when they changed (a layer chosen), else null. Sent whole: the API replaces them. */
export function changedZartigl(
  draft: ZartiglSpec | null,
  stored: ZartiglSpec | null,
): Record<string, unknown> | null {
  if (!draft || !draft.layer || JSON.stringify(draft) === JSON.stringify(stored)) return null;
  return {
    layer: draft.layer,
    source: draft.source,
    ...(draft.timeRange ? { timeRange: draft.timeRange } : {}),
    ...(draft.time ? { time: draft.time } : {}),
    ...(draft.depth !== null ? { depth: draft.depth } : {}),
    geoVideo: draft.geoVideo,
    style: draft.style,
  };
}

/** A band of a COG, as GDAL read it at the upload. */
export interface CogBand {
  /** GDAL data type (`Byte`, `Float32`…). */
  type: string;
  /** Colour interpretation (`Gray`, `Red`, `Alpha`…). */
  interp: string;
  nodata: number | null;
  stats: { min: number; max: number; mean: number; std: number } | null;
  /** Counts of equal bins from `min` to `max`. */
  hist: { min: number; max: number; counts: number[] } | null;
}

export interface CogForm {
  bands: CogBand[];
}

/** A vector layer of a `PMTiles` archive: its fields by name, typed as `vector_layers` (`Number`, `String`, `Boolean`). */
export interface HostedLayer {
  id: string;
  geometry: string | null;
  fields: Record<string, string>;
}

/** The layers of the archive of a `PMTiles` view, and the one drawn. */
export interface HostedForm {
  layer: string | null;
  layers: HostedLayer[];
}

/** A source as its picker shows it. */
export interface EditSource {
  id: string;
  title: Record<string, string>;
}

/** The geometry and attributes of a source layer. */
export interface SourceInfo {
  /** Null: no geometry MapX draws. */
  geometry: {
    kind: 'point' | 'line' | 'polygon';
    count: number;
    /** Every kind present, most frequent first. */
    kinds: { kind: 'point' | 'line' | 'polygon'; count: number }[];
  } | null;
  attributes: { name: string; type: 'number' | 'string' }[];
}

/** What the Source section of a vector view edits. */
export interface SourceDraft {
  layer: EditSource | null;
  attribute: string;
  /** Secondary attributes (popup, table, dashboard). */
  attributes: string[];
  mask: EditSource | null;
  /** The kind of geometry drawn (a layer may hold several); empty: as the API decides. */
  geometry: string;
}

/** Stored types: a local view (`gj`) is not edited here. */
const TYPES: readonly ItemType[] = VIEW_TYPES;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const texts = (v: unknown): Record<string, string> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    : {};
const only = (list: readonly string[], v: unknown): string[] =>
  list.filter((g) => strings(v).includes(g));

export const decodeProjects = (v: unknown): EditProject[] =>
  (Array.isArray(v) ? v : []).flatMap((p) =>
    isObject(p) && typeof p.id === 'string' ? [{ id: p.id, title: texts(p.title) }] : [],
  );

export const decodeUsers = (v: unknown): EditUser[] =>
  (Array.isArray(v) ? v : []).flatMap((u) =>
    isObject(u) && typeof u.id === 'string'
      ? [{ id: u.id, email: typeof u.email === 'string' ? u.email : null }]
      : [],
  );

/** The editor's answer, or null when it is not one. */
export function decodeForm(body: unknown): EditForm | null {
  if (!isObject(body) || !isObject(body.view)) return null;
  const v = body.view;
  const type = TYPES.find((t) => t === v.type);
  if (typeof v.id !== 'string' || typeof v.versionId !== 'string' || !v.versionId || !type)
    return null;
  const data = isObject(v.data) ? v.data : {};
  // The listed projects, in the stored order (ids the answer misses keep their place).
  const known = new Map(decodeProjects(body.projects).map((p) => [p.id, p]));
  return {
    id: v.id,
    type,
    versionId: v.versionId,
    projectId: typeof v.projectId === 'string' ? v.projectId : null,
    data,
    draft: {
      title: texts(data.title),
      abstract: texts(data.abstract),
      projects: strings(data.projects).map((id) => known.get(id) ?? { id, title: {} }),
      readers: only(READER_GROUPS, v.readers),
      editorGroups: only(EDITOR_GROUPS, v.editorGroups),
      editors: decodeUsers(body.editors),
    },
    source: type === 'vt' ? withTitles(decodeSource(data), decodeSources(body.sources)) : null,
    raster: type === 'rt' ? decodeRaster(data, decodeSources(body.sources)) : null,
    author: typeof body.author === 'string' && body.author.trim() ? body.author.trim() : null,
    pickSources: body.pickSources === true,
    code:
      type === 'cc'
        ? {
            methods: typeof data.methods === 'string' ? data.methods : '',
            metadata: metadataOf(data, decodeSources(body.sources)),
          }
        : null,
    writeCode: body.writeCode === true,
    hosted: type === 'vp' ? decodeHosted(data, body.layers) : null,
    cog: type === 'vr' ? decodeCog(body.cog) : null,
    zartigl: type === 'vz' ? (decodeZartigl(data) ?? NO_ZARTIGL) : null,
  };
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function decodeCog(cog: unknown): CogForm {
  const bands = isObject(cog) && Array.isArray(cog.bands) ? cog.bands : [];
  return {
    bands: bands.flatMap((b) =>
      isObject(b) && typeof b.type === 'string'
        ? [
            {
              type: b.type,
              interp: typeof b.interp === 'string' ? b.interp : '',
              nodata: finite(b.nodata) ? b.nodata : null,
              stats:
                finite(b.min) && finite(b.max) && finite(b.mean) && finite(b.std)
                  ? { min: b.min, max: b.max, mean: b.mean, std: b.std }
                  : null,
              hist: decodeHist(b.hist),
            },
          ]
        : [],
    ),
  };
}

function decodeHist(h: unknown): CogBand['hist'] {
  if (!isObject(h) || !finite(h.min) || !finite(h.max) || !(h.max > h.min)) return null;
  const counts = Array.isArray(h.counts) ? h.counts.filter(finite) : [];
  return counts.length > 0 ? { min: h.min, max: h.max, counts } : null;
}

function decodeHosted(data: Record<string, unknown>, layers: unknown): HostedForm {
  const source = isObject(data.source) ? data.source : {};
  return {
    layer: typeof source.layer === 'string' && source.layer ? source.layer : null,
    layers: (Array.isArray(layers) ? layers : []).flatMap((l) =>
      isObject(l) && typeof l.id === 'string'
        ? [
            {
              id: l.id,
              geometry: typeof l.geometry === 'string' ? l.geometry : null,
              fields: isObject(l.fields) ? texts(l.fields) : {},
            },
          ]
        : [],
    ),
  };
}

/** The fields of a layer of the archive, as the attribute picker lists columns. */
export function hostedColumns(hosted: HostedForm | null, layer: string): SourceInfo['attributes'] {
  const fields = hosted?.layers.find((l) => l.id === layer)?.fields ?? {};
  return Object.entries(fields).map(([name, kind]) => ({
    name,
    type: kind === 'Number' ? 'number' : 'string',
  }));
}

/** The API body of the layer and attribute of a `PMTiles` view (null: one style for all). */
export function hostedBody(layer: string, attribute: string): Record<string, unknown> {
  return { hosted: { layer, attribute: attribute || null } };
}

/** The layer and mask with the titles the answer gives. */
function withTitles(d: SourceDraft, known: EditSource[]): SourceDraft {
  const titled = (s: EditSource | null) => (s ? (known.find((k) => k.id === s.id) ?? s) : null);
  return { ...d, layer: titled(d.layer), mask: titled(d.mask) };
}

const sourceRef = (id: unknown): EditSource | null =>
  typeof id === 'string' && id ? { id, title: {} } : null;

/** The Source section of a stored vector document (titles come from the picker). */
export function decodeSource(data: Record<string, unknown>): SourceDraft {
  const source = isObject(data.source) ? data.source : {};
  const info = isObject(source.layerInfo) ? source.layerInfo : {};
  const attribute = isObject(data.attribute) ? data.attribute : {};
  const name = typeof attribute.name === 'string' ? attribute.name : '';
  return {
    layer: sourceRef(info.name),
    attribute: name,
    attributes: strings(attribute.names).filter((n, i, all) => n !== name && all.indexOf(n) === i),
    mask: sourceRef(info.maskName),
    geometry:
      isObject(data.geometry) && typeof data.geometry.type === 'string' ? data.geometry.type : '',
  };
}

export const decodeSources = (v: unknown): EditSource[] =>
  (Array.isArray(v) ? v : []).flatMap((s) =>
    isObject(s) && typeof s.id === 'string' ? [{ id: s.id, title: texts(s.title) }] : [],
  );

const KINDS = ['point', 'line', 'polygon'] as const;

type Kind = (typeof KINDS)[number];
const kindCount = (v: unknown): { kind: Kind; count: number } | null => {
  if (!isObject(v) || typeof v.count !== 'number') return null;
  const kind = KINDS.find((k) => k === v.kind);
  return kind ? { kind, count: v.count } : null;
};

export function decodeSourceInfo(v: unknown): SourceInfo | null {
  if (!isObject(v)) return null;
  const g = isObject(v.geometry) ? v.geometry : null;
  const geometry = kindCount(g);
  const kinds = (Array.isArray(g?.kinds) ? g.kinds : []).flatMap((k) => {
    const one = kindCount(k);
    return one ? [one] : [];
  });
  return {
    geometry: geometry ? { ...geometry, kinds: kinds.length ? kinds : [geometry] } : null,
    attributes: (Array.isArray(v.attributes) ? v.attributes : []).flatMap((a) =>
      isObject(a) && typeof a.name === 'string'
        ? [{ name: a.name, type: a.type === 'number' ? ('number' as const) : ('string' as const) }]
        : [],
    ),
  };
}

/**
 * Errors of the Source section, by field. `loaded`: the section as read; a
 * layer in use cannot be cleared (a vector view draws a layer).
 */
export function sourceErrors(
  d: SourceDraft,
  loaded?: SourceDraft | null,
): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {};
  if (!d.layer && loaded?.layer) out['source.layer'] = 'app_view_edit_layer_required';
  if (d.layer && !d.attribute) out['source.attribute'] = 'app_view_edit_attribute_required';
  if (d.layer && d.mask?.id === d.layer.id) out['source.mask'] = 'app_view_edit_mask_same';
  return out;
}

/** The API body of the Source section; null when no layer is chosen. */
export function sourceBody(d: SourceDraft): Record<string, unknown> | null {
  if (!d.layer) return null;
  return {
    layer: d.layer.id,
    attribute: d.attribute,
    attributes: d.attributes.filter((a) => a !== d.attribute),
    mask: d.mask?.id ?? null,
    geometry: d.geometry || null,
  };
}

/** The source to send: only when it changed since read (a save of other fields leaves it alone). */
export function changedSource(
  d: SourceDraft | null,
  loaded: SourceDraft | null,
): Record<string, unknown> | null {
  const now = d ? sourceBody(d) : null;
  const was = loaded ? sourceBody(loaded) : null;
  return now && JSON.stringify(now) !== JSON.stringify(was) ? now : null;
}

const trimmed = (t: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(t)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v),
  );

/** Errors of a draft by field (`title.en`), as the API would refuse it. */
export function generalErrors(d: GeneralDraft): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {};
  if (!d.title.en?.trim()) out['title.en'] = 'app_view_edit_title_required';
  for (const [field, values, max] of [
    ['title', d.title, TITLE_MAX],
    ['abstract', d.abstract, ABSTRACT_MAX],
  ] as const)
    for (const [lang, text] of Object.entries(values))
      if ([...text].length > max) out[`${field}.${lang}`] = 'app_view_edit_too_long';
  return out;
}

/** The General part to send: only when it changed since read (legacy views save back equal). */
export function changedGeneral(
  versionId: string,
  d: GeneralDraft,
  loaded: GeneralDraft,
): Record<string, unknown> | null {
  const now = generalBody(versionId, d);
  return JSON.stringify(now) === JSON.stringify(generalBody(versionId, loaded)) ? null : now;
}

/** The API body of the General section. */
export function generalBody(versionId: string, d: GeneralDraft): Record<string, unknown> {
  return {
    versionId,
    // As written (blank entries too): an untouched language saves back equal.
    title: { ...d.title },
    abstract: { ...d.abstract },
    projects: d.projects.map((p) => p.id),
    readers: READER_GROUPS.filter((g) => d.readers.includes(g)),
    editorGroups: EDITOR_GROUPS.filter((g) => d.editorGroups.includes(g)),
    editors: d.editors.map((u) => u.id),
  };
}

export type SaveError = 'stale' | 'forbidden' | 'failed' | string;
export type SaveResult = { ok: true; versionId: string } | { ok: false; error: SaveError };

export interface ViewEditApi {
  load(project: string, view: string, signal: AbortSignal): Promise<EditForm | null>;
  save(project: string, view: string, body: Record<string, unknown>): Promise<SaveResult>;
  /** Projects where the view may be shown, matching `text` (a few). */
  searchProjects(
    project: string,
    view: string,
    text: string,
    signal: AbortSignal,
  ): Promise<EditProject[]>;
  /** Members of the view's project, matching `text` (a few; none when not allowed). */
  searchMembers(
    project: string,
    view: string,
    text: string,
    signal: AbortSignal,
  ): Promise<EditUser[]>;
  /** Sources the caller may pick for the view, matching `text` (a few): vector layers, or external metadata. */
  searchSources(
    project: string,
    view: string,
    text: string,
    signal: AbortSignal,
    kind?: 'vector' | 'external',
  ): Promise<EditSource[]>;
  /** A source's geometry and attributes; null when it cannot be read. */
  sourceInfo(
    project: string,
    view: string,
    source: string,
    signal: AbortSignal,
  ): Promise<SourceInfo | null>;
}

const path = (project: string, view: string) =>
  `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}`;

export function createViewEditApi(fetchFn: typeof fetch = (...a) => fetch(...a)): ViewEditApi {
  const read = async (url: string, signal: AbortSignal): Promise<unknown> => {
    try {
      const res = await fetchFn(url, { credentials: 'same-origin', signal });
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    }
  };
  const field = (body: unknown, key: string): unknown => (isObject(body) ? body[key] : null);
  const q = (text: string) => `?q=${encodeURIComponent(text)}`;
  return {
    async load(project, view, signal) {
      return decodeForm(await read(`${path(project, view)}/edit`, signal));
    },
    async searchProjects(project, view, text, signal) {
      const body = await read(`${path(project, view)}/edit/projects${q(text)}`, signal);
      return decodeProjects(field(body, 'projects'));
    },
    async searchMembers(project, view, text, signal) {
      const body = await read(`${path(project, view)}/edit/members${q(text)}`, signal);
      return decodeUsers(field(body, 'members'));
    },
    async searchSources(project, view, text, signal, kind = 'vector') {
      const type = kind === 'external' ? '&type=external' : '';
      const body = await read(`${path(project, view)}/edit/sources${q(text)}${type}`, signal);
      return decodeSources(field(body, 'sources'));
    },
    async sourceInfo(project, view, source, signal) {
      const url = `${path(project, view)}/edit/sources/${encodeURIComponent(source)}`;
      return decodeSourceInfo(await read(url, signal));
    },
    async save(project, view, body) {
      try {
        const res = await fetchFn(path(project, view), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const answer: unknown = await res.json().catch(() => null);
        if (res.ok && isObject(answer) && typeof answer.versionId === 'string')
          return { ok: true, versionId: answer.versionId };
        if (res.status === 409) return { ok: false, error: 'stale' };
        if (res.status === 401 || res.status === 403) return { ok: false, error: 'forbidden' };
        if (res.status === 400 && isObject(answer) && typeof answer.error === 'string')
          return { ok: false, error: answer.error };
        return { ok: false, error: 'failed' };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
  };
}

/** What the Raster section of a raster view edits (legacy raster source). */
export interface RasterDraft {
  tiles: string;
  legend: string;
  tileSize: 256 | 512;
  useMirror: boolean;
  legendTitles: Record<string, string>;
  /** The external source holding its metadata. */
  metadata: EditSource | null;
}

/** The Raster section of a stored raster document. */
export function decodeRaster(data: Record<string, unknown>, known: EditSource[] = []): RasterDraft {
  const s = isObject(data.source) ? data.source : {};
  const tiles = strings(s.tiles)[0] ?? '';
  const meta = typeof s.metadataId === 'string' && s.metadataId ? s.metadataId : null;
  return {
    tiles,
    legend: typeof s.legend === 'string' ? s.legend : '',
    // Stored as a number or a string, as the map reads it.
    tileSize: Number(s.tileSize) === 256 ? 256 : 512,
    useMirror: s.useMirror === true,
    legendTitles: texts(s.legendTitles),
    metadata: meta ? (known.find((k) => k.id === meta) ?? { id: meta, title: {} }) : null,
  };
}

/** An http(s) URL without credentials (placeholders allowed), as the API checks. */
export function urlOk(url: string): boolean {
  if (url.length > 4000 || /[\s\p{Cc}\\]/u.test(url) || !/^https?:\/\//i.test(url)) return false;
  try {
    // Placeholders filled in, parsed as the browser will.
    const u = new URL(url.replace(/\{[^}]*\}/g, '0'));
    return /^https?:$/.test(u.protocol) && Boolean(u.hostname) && !u.username && !u.password;
  } catch {
    return false;
  }
}

/** Errors of the Raster section, by field; `loaded`: as read (an established metadata link stays). */
export function rasterErrors(
  d: RasterDraft,
  loaded?: RasterDraft | null,
): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {};
  if (loaded?.metadata && !d.metadata) out['raster.metadata'] = 'app_view_edit_metadata_required';
  if (!d.tiles.trim()) out['raster.tiles'] = 'app_view_edit_tiles_required';
  else if (!urlOk(d.tiles.trim())) out['raster.tiles'] = 'app_view_edit_bad_url';
  if (d.legend.trim() && !urlOk(d.legend.trim())) out['raster.legend'] = 'app_view_edit_bad_url';
  return out;
}

export function rasterBody(d: RasterDraft): Record<string, unknown> {
  return {
    tiles: d.tiles.trim(),
    legend: d.legend.trim() || null,
    tileSize: d.tileSize,
    useMirror: d.useMirror,
    legendTitles: trimmed(d.legendTitles),
    metadataId: d.metadata?.id ?? null,
  };
}

/** The raster source to send: only when it changed since read. */
export function changedRaster(
  d: RasterDraft | null,
  loaded: RasterDraft | null,
): Record<string, unknown> | null {
  if (!d) return null;
  const now = rasterBody(d);
  return loaded && JSON.stringify(now) === JSON.stringify(rasterBody(loaded)) ? null : now;
}

/** World extent in Web Mercator: the sample tile of a test (zoom 0). */
const WORLD_3857 = '-20037508.34,-20037508.34,20037508.34,20037508.34';

/** The zoom 0 tile of a template (WMS `{bbox-epsg-3857}`, or `{z}/{x}/{y}`). */
export function sampleTile(template: string): string {
  return template
    .replace('{bbox-epsg-3857}', WORLD_3857)
    .replace(/\{z\}|\{x\}|\{y\}/g, '0')
    .replace('{quadkey}', '0');
}

/** What the code window of a custom code view edits (legacy `data.methods`). */
export interface CodeDraft {
  methods: string;
  /** The external source holding its metadata (legacy required one). */
  metadata: EditSource | null;
}

/** The metadata link of a raster or custom code document, titled from the answer. */
function metadataOf(data: Record<string, unknown>, known: EditSource[]): EditSource | null {
  const s = isObject(data.source) ? data.source : {};
  const id = typeof s.metadataId === 'string' && s.metadataId ? s.metadataId : null;
  return id ? (known.find((k) => k.id === id) ?? { id, title: {} }) : null;
}

/** The API body of a code save: the code alone (the other fields stay as stored). */
export function codeBody(versionId: string, d: CodeDraft): Record<string, unknown> {
  return { versionId, code: { methods: d.methods, metadataId: d.metadata?.id ?? null } };
}

/** The API body of a vector style save: the style alone (the other fields stay as stored). */
export function styleBody(
  versionId: string,
  style: Record<string, unknown>,
): Record<string, unknown> {
  return { versionId, style };
}

export type CreateResult = { ok: true; id: string } | { ok: false; error: SaveError };

/** Creates a view of a type with a title in one language (publishers; custom code: developers). */
export async function createView(
  project: string,
  type: ItemType,
  title: Record<string, string>,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<CreateResult> {
  try {
    const res = await fetchFn(`/api/projects/${encodeURIComponent(project)}/views`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type, title }),
    });
    const answer: unknown = await res.json().catch(() => null);
    if (res.ok && isObject(answer) && typeof answer.id === 'string')
      return { ok: true, id: answer.id };
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'forbidden' };
    if (res.status === 400 && isObject(answer) && typeof answer.error === 'string')
      return { ok: false, error: answer.error };
    return { ok: false, error: 'failed' };
  } catch {
    return { ok: false, error: 'failed' };
  }
}

/** Deletes a view with all its versions (its editors, in its own project). */
export async function deleteView(
  project: string,
  view: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<boolean> {
  try {
    const res = await fetchFn(path(project, view), {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    return res.ok;
  } catch {
    return false;
  }
}
