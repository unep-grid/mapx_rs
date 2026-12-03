// SPDX-License-Identifier: GPL-3.0-or-later
// The settings of a zartigl view (`vz`, docs/views.md, "Zartigl views"), as
// stored in `data.zartigl` (checked by the API, view_edit/zartigl.rs): the
// options of `@fxi/zartigl` a view keeps, the shape of the legacy
// `ArcoMapLegend` options without its elements. Decoded here without the
// package, so the list never loads it.

/** The steps shown: the last ones (an ISO 8601 duration), or between two dates. */
export type ZartiglTimeRange = { trailing: string } | { start?: string; end?: string };

export interface ZartiglGeoVideo {
  autoplay?: boolean;
  loop?: boolean;
  stepsPerSecond?: number;
}

/** The zartigl layer style, as the engine reads it (README, "Layer style"). */
export type ZartiglStyle = Readonly<Record<string, unknown>>;

export interface ZartiglSpec {
  /** Catalog entry id or alias. */
  layer: string;
  /** `auto`, a source type (`geovideo`, `zarr`, `wmts`) or a source id. */
  source: string;
  timeRange: ZartiglTimeRange | null;
  /** ISO 8601; null: the engine's choice (the latest past step). */
  time: string | null;
  depth: number | null;
  geoVideo: ZartiglGeoVideo;
  style: ZartiglStyle;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

const finite = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null;

function timeRange(v: unknown): ZartiglTimeRange | null {
  if (!isObject(v)) return null;
  const trailing = text(v.trailing);
  if (trailing) return { trailing };
  const [start, end] = [text(v.start), text(v.end)];
  if (!start && !end) return null;
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

function geoVideo(v: unknown): ZartiglGeoVideo {
  if (!isObject(v)) return {};
  const out: ZartiglGeoVideo = {};
  if (typeof v.autoplay === 'boolean') out.autoplay = v.autoplay;
  if (typeof v.loop === 'boolean') out.loop = v.loop;
  const sps = finite(v.stepsPerSecond);
  if (sps !== null && sps > 0) out.stepsPerSecond = sps;
  return out;
}

/** The settings of a stored document; null without a layer (a view not set up yet). */
export function decodeZartigl(data: Record<string, unknown>): ZartiglSpec | null {
  const z = data.zartigl;
  if (!isObject(z)) return null;
  const layer = text(z.layer);
  if (!layer) return null;
  return {
    layer,
    source: text(z.source) ?? 'auto',
    timeRange: timeRange(z.timeRange),
    time: text(z.time),
    depth: finite(z.depth),
    geoVideo: geoVideo(z.geoVideo),
    style: isObject(z.style) ? z.style : {},
  };
}

/** The settings as stored (`data.zartigl`, checked by the API): unset steps and dates left out. */
export function encodeZartigl(spec: ZartiglSpec) {
  return {
    layer: spec.layer,
    source: spec.source,
    ...(spec.timeRange ? { timeRange: spec.timeRange } : {}),
    ...(spec.time ? { time: spec.time } : {}),
    ...(spec.depth !== null ? { depth: spec.depth } : {}),
    geoVideo: spec.geoVideo,
    style: spec.style,
  };
}

/** The options of the engine for a view (without its map, catalog and id): the settings as stored. */
export const zartiglOptions = encodeZartigl;
