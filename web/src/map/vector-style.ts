// SPDX-License-Identifier: GPL-3.0-or-later
// Vector view styles (docs/views.md, "Vector layers"): the legacy style of a
// vector view (`data.style`: rules, nulls, custom style, zoom and border
// settings) decoded once, then turned into MapLibre layers over the view's
// tiles and into its legend. Rebuilt from the behaviour of legacy MapX
// (`style_vt/view_to_mb_layers.js`, `simple_layer.js`), not from its code.
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';

import type { I18nText } from '../views/types';

export type GeometryKind = 'point' | 'line' | 'polygon';

export interface StyleRule {
  /** A number, a category (text, number or boolean, as stored), or `all` (one rule for every feature). */
  value: string | number | boolean;
  /** Upper bound of a numeric class; null: up to the next rule. */
  valueTo: number | null;
  color: string;
  opacity: number;
  /** Null: the default size of the geometry. */
  size: number | null;
  /** Icon (points) or pattern (polygons) of the MapX sprites; null: none. */
  sprite: string | null;
  label: I18nText;
}

export interface CustomStyle {
  type: string;
  paint: Record<string, unknown>;
  layout: Record<string, unknown>;
  filter: unknown[] | null;
  minzoom: number;
  maxzoom: number;
}

export interface VectorSpec {
  /** Source table (`data.source.layerInfo.name`); a `PMTiles` view: the layer of its archive (`data.source.layer`). */
  source: string;
  /** Styled attribute; null: one style for all. */
  attribute: string | null;
  /** Numeric classes (`attribute.type` number) or categories. */
  numeric: boolean;
  /** `attribute.type` as stored (legacy: `number`, `string`, a PostgreSQL type…); null when absent. */
  attributeType: string | null;
  /** Attributes in the tiles besides the styled one (`attribute.names`). */
  names: string[];
  geometry: GeometryKind;
  /** `geometry.type` is point, line or polygon (legacy `geomOk`); else drawn as points. */
  geometryKnown: boolean;
  rules: StyleRule[];
  /** Style of the features without a value (or with the null value); null: legacy default. */
  nulls: StyleRule | null;
  hideNulls: boolean;
  includeUpperBound: boolean;
  reverseLayer: boolean;
  showSymbolLabel: boolean;
  zoom: { min: number; max: number; factorMin: number; factorMax: number; exponent: number };
  border: { enable: boolean; color: string | null; opacity: number; auto: boolean };
  /** Legend title by language (legacy `titleLegend`); empty: the default title. */
  titleLegend: I18nText;
  /** A custom MapLibre layer that replaces the rules, when enabled. */
  custom: CustomStyle | null;
}

const LANGS = ['en', 'fr', 'es', 'ru', 'zh', 'ar', 'de', 'bn', 'fa', 'ps'] as const;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};
const bool = (v: unknown): boolean => v === true || v === 'true';
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function decodeRule(raw: unknown): StyleRule | null {
  if (!isObject(raw)) return null;
  const value =
    typeof raw.value === 'boolean'
      ? raw.value
      : typeof raw.value === 'number' && Number.isFinite(raw.value)
        ? raw.value
        : typeof raw.value === 'string' && raw.value.trim() !== ''
          ? raw.value
          : null;
  if (value === null) return null;
  const label: Record<string, string> = {};
  for (const l of LANGS) {
    const text = raw[`label_${l}`];
    if (typeof text === 'string' && text.trim()) label[l] = text.trim();
  }
  const color =
    typeof raw.color === 'string' && HEX.test(raw.color.trim()) ? raw.color.trim() : '#a9a9a9';
  const to = raw.value_to;
  return {
    value,
    valueTo:
      typeof to === 'number' && Number.isFinite(to)
        ? to
        : typeof to === 'string' && to.trim() !== '' && Number.isFinite(Number(to))
          ? Number(to)
          : null,
    color,
    opacity: Math.min(1, Math.max(0, num(raw.opacity, 0.5))),
    size:
      raw.size === undefined || raw.size === null || raw.size === ''
        ? null
        : Math.max(0, num(raw.size, 0)),
    sprite:
      typeof raw.sprite === 'string' && raw.sprite.trim() && raw.sprite !== 'none'
        ? raw.sprite.trim()
        : null,
    label,
  };
}

function decodeCustom(raw: unknown): CustomStyle | null {
  if (!isObject(raw) || typeof raw.json !== 'string') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.json);
  } catch {
    return null;
  }
  if (!isObject(parsed) || parsed.enable !== true) return null;
  const type =
    typeof parsed.type === 'string' && CUSTOM_TYPES.has(parsed.type) ? parsed.type : 'circle';
  return {
    type,
    paint: isObject(parsed.paint) ? parsed.paint : {},
    layout: isObject(parsed.layout) ? parsed.layout : {},
    filter: Array.isArray(parsed.filter) && parsed.filter.length > 0 ? parsed.filter : null,
    minzoom: num(parsed.minzoom, 0),
    maxzoom: num(parsed.maxzoom, 22),
  };
}

const CUSTOM_TYPES = new Set(['circle', 'line', 'fill', 'symbol', 'fill-extrusion', 'heatmap']);

/** The vector style of a view document; null when it is not a drawable vector view. */
export function decodeVector(data: Record<string, unknown>): VectorSpec | null {
  // A PMTiles view (`vp`) names the layer of its archive.
  const source = !isObject(data.source)
    ? null
    : data.source.type === 'pmtiles'
      ? data.source.layer
      : isObject(data.source.layerInfo)
        ? data.source.layerInfo.name
        : null;
  if (typeof source !== 'string' || !source.trim()) return null;
  const attribute =
    isObject(data.attribute) &&
    typeof data.attribute.name === 'string' &&
    data.attribute.name.trim()
      ? data.attribute.name
      : null;
  const attributeType = isObject(data.attribute) ? data.attribute.type : null;
  const geometryType = isObject(data.geometry) ? data.geometry.type : null;
  const geometry: GeometryKind =
    geometryType === 'line' || geometryType === 'polygon' ? geometryType : 'point';
  const style = isObject(data.style) ? data.style : {};
  const zoom = isObject(style.zoomConfig) ? style.zoomConfig : {};
  const border = isObject(style.polygonBorderConfig) ? style.polygonBorderConfig : {};
  const rules = (Array.isArray(style.rules) ? style.rules : [])
    .map(decodeRule)
    .filter((r): r is StyleRule => r !== null);
  return {
    source,
    attribute,
    numeric: attributeType === 'number',
    attributeType:
      typeof attributeType === 'string' && attributeType.trim() ? attributeType.trim() : null,
    names:
      isObject(data.attribute) && Array.isArray(data.attribute.names)
        ? data.attribute.names.filter((n): n is string => typeof n === 'string' && n.trim() !== '')
        : [],
    geometry,
    geometryKnown:
      geometryType === 'point' || geometryType === 'line' || geometryType === 'polygon',
    rules,
    nulls: nullsOf(style.nulls),
    hideNulls: bool(style.hideNulls),
    includeUpperBound: bool(style.includeUpperBoundInInterval),
    reverseLayer: bool(style.reverseLayer),
    showSymbolLabel: bool(style.showSymbolLabel),
    zoom: {
      min: num(zoom.zoomMin, 0),
      max: num(zoom.zoomMax, 22),
      factorMin: num(zoom.sizeFactorZoomMin, 0),
      factorMax: num(zoom.sizeFactorZoomMax, 0),
      exponent: num(zoom.sizeFactorZoomExponent, 1),
    },
    border: {
      enable: bool(border.enable),
      color: typeof border.color === 'string' && HEX.test(border.color) ? border.color : null,
      opacity: Math.min(1, Math.max(0, num(border.opacity, 0.5))),
      auto: bool(border.enableAutoColor),
    },
    titleLegend: textsOf(style.titleLegend),
    custom: decodeCustom(style.custom),
  };
}

/** Non-empty texts by language of a legacy `{ en: …, fr: … }` object. */
function textsOf(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isObject(raw)) return out;
  for (const [lang, text] of Object.entries(raw)) {
    if (typeof text === 'string' && text.trim()) out[lang] = text.trim();
  }
  return out;
}

/** The legacy null rule may have an empty value (no value: missing attribute). */
function nullsOf(raw: unknown): StyleRule | null {
  if (!Array.isArray(raw) || !isObject(raw[0])) return null;
  const r = raw[0];
  const label: Record<string, string> = {};
  for (const l of LANGS) {
    const text = r[`label_${l}`];
    if (typeof text === 'string' && text.trim()) label[l] = text.trim();
  }
  return {
    value:
      typeof r.value === 'number' || (typeof r.value === 'string' && r.value.trim() !== '')
        ? (r.value as string | number)
        : '',
    valueTo: null,
    color: typeof r.color === 'string' && HEX.test(r.color) ? r.color : '#a9a9a9',
    opacity: Math.min(1, Math.max(0, num(r.opacity, 0.5))),
    size:
      r.size === undefined || r.size === null || r.size === '' ? null : Math.max(0, num(r.size, 0)),
    sprite:
      typeof r.sprite === 'string' && r.sprite.trim() && r.sprite !== 'none'
        ? r.sprite.trim()
        : null,
    label,
  };
}

// ── Colours ─────────────────────────────────────────────────────────────

const HSL = /^hsla?\(\s*([\d.]+)\s*,\s*([\d.]+)%\s*,\s*([\d.]+)%/i;

/** Channels of a hex colour (the rules) or an `hsl()` one (the view palette, theme/view-colors.ts). */
function rgb(color: string): [number, number, number] {
  const m = HSL.exec(color.trim());
  if (m) {
    const [h, s, l] = [Number(m[1]) % 360, Number(m[2]) / 100, Number(m[3]) / 100];
    const k = (n: number) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return [0, 8, 4].map((n) =>
      Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))),
    ) as [number, number, number];
  }
  const h = color.replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

const rgba = ([r, g, b]: [number, number, number], a: number) =>
  `rgba(${r},${g},${b},${Math.round(a * 1000) / 1000})`;
/** Towards black (`amount` < 0) or white (> 0), by a share of the distance. */
const shade = (c: [number, number, number], amount: number): [number, number, number] =>
  c.map((v) => Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount)) as [
    number,
    number,
    number,
  ];
const luminance = ([r, g, b]: [number, number, number]) =>
  (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Fill colour of a rule with its opacity. */
export const ruleColor = (rule: StyleRule): string => rgba(rgb(rule.color), rule.opacity);

/** Text of a symbol label: the English label (the map is not re-drawn per language), else the value. */
const symbolLabel = (rule: StyleRule): string =>
  rule.label.en ?? Object.values(rule.label)[0] ?? String(rule.value);

/** Outline of a polygon rule: none, the configured colour, or a darker or lighter shade that contrasts. */
export function borderColor(spec: VectorSpec, rule: StyleRule): string {
  if (!spec.border.enable) return 'rgba(0,0,0,0)';
  const base = rgb(rule.color);
  if (spec.border.auto)
    return rgba(shade(base, luminance(base) > 0.5 ? -0.4 : 0.4), spec.border.opacity);
  return rgba(spec.border.color ? rgb(spec.border.color) : shade(base, -0.4), spec.border.opacity);
}

// ── Layers ──────────────────────────────────────────────────────────────

export interface LayerContext {
  /** Id of the vector source of the view on the map. */
  source: string;
  /** Layer of the tiles: the view id. */
  sourceLayer: string;
  /** Prefix of the layer ids of the view. */
  prefix: string;
  /** Sprite image name on the map and its width, or null when the map has none of that name. */
  sprite: (name: string) => { image: string; width: number } | null;
  /** Colour of a view without rules (legacy: a random one). */
  fallbackColor: string;
}

export interface LegendItem {
  label: I18nText;
  /** Fallback label: the value of the rule. */
  value: string;
  color: string;
  /** rgba with the rule opacity. */
  fill: string;
  border: string | null;
  geometry: GeometryKind;
  sprite: string | null;
  /** The null-value rule. */
  isNull: boolean;
  /** The features of this class (the legend filter, legacy `rule.filter`). */
  filter: FilterSpecification;
  /** The same class for a table (the API filters rows): a value, a range, the null class, or every feature. */
  match: LegendMatch;
}

/** A numeric class: from, to (null: open), and whether each bound is included. */
export type LegendRange = [number, number | null, boolean, boolean];

export type LegendMatch =
  { value: string } | { range: LegendRange } | { nulls: true } | { all: true } | { none: true };

export interface VectorLayers {
  /** Bottom to top. */
  layers: LayerSpecification[];
  legend: LegendItem[];
}

const DEFAULT_SIZE: Record<GeometryKind, number> = { point: 10, line: 2, polygon: 2 };

/** A size, scaled with the zoom when the view sets zoom factors (legacy `sizeFactorZoom*`). */
function size(spec: VectorSpec, value: number, factor = 1): number | ExpressionSpecification {
  const { min, max, factorMin, factorMax, exponent } = spec.zoom;
  if (factorMin === 0 && factorMax === 0) return value * factor;
  return [
    'interpolate',
    ['exponential', exponent],
    ['zoom'],
    min,
    factorMin * value * factor,
    Math.max(max, min + 1),
    factorMax * value * factor,
  ];
}

/**
 * The styled attribute in a tile. `gid` is the feature id of the tile (an
 * integer gid) or a property (any other gid): read from either.
 */
function attr(attribute: string): ExpressionSpecification {
  return attribute === 'gid' ? ['coalesce', ['id'], ['get', 'gid']] : ['get', attribute];
}

function has(attribute: string): ExpressionSpecification {
  return attribute === 'gid' ? ['any', ['!=', ['id'], null], ['has', 'gid']] : ['has', attribute];
}

/** The value of the styled attribute for numeric classes. */
const numberOf = (attribute: string): ExpressionSpecification => ['to-number', attr(attribute), 0];

/** A numeric bound, or null when the value is not a number. */
function bound(value: string | number | boolean): number | null {
  if (typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return typeof value === 'string' && value.trim() === '' ? null : Number.isFinite(n) ? n : null;
}

/**
 * Filters of the features with a value and of the null class (legacy):
 * without a null value, the null class is the features missing the
 * attribute; with one, the features holding it.
 */
function nullFilters(
  spec: VectorSpec,
  attribute: string,
): { withValue: FilterSpecification; nullOnes: FilterSpecification } {
  const present = has(attribute);
  const nullValue = spec.hideNulls ? '' : (spec.nulls?.value ?? '');
  if (nullValue === '')
    return { withValue: present as FilterSpecification, nullOnes: ['!', present] };
  const sentinel = spec.numeric ? bound(nullValue) : null;
  const isNull: ExpressionSpecification =
    sentinel !== null
      ? ['==', numberOf(attribute), sentinel]
      : ['==', ['to-string', attr(attribute)], String(nullValue)];
  return { withValue: ['all', present, ['!', isNull]], nullOnes: ['all', present, isNull] };
}

/** One rule and its filter; classes that repeat an upper bound are dropped (legacy). */
interface Classed {
  rule: StyleRule;
  index: number;
  filter: FilterSpecification;
  match: LegendMatch;
}

/** The class filters of the rules (legacy order and bounds). */
function ruleFilters(spec: VectorSpec, attribute: string, rules: readonly StyleRule[]): Classed[] {
  if (!spec.numeric) {
    // Categories compare as stored: 1, "1" and true are three classes.
    return rules.map((rule, index) => ({
      rule,
      index,
      filter: ['==', attr(attribute), rule.value] as FilterSpecification,
      match: { value: String(rule.value) },
    }));
  }
  const v = numberOf(attribute);
  const out: Classed[] = [];
  let lastUpper: number | null = null;
  rules.forEach((rule, index) => {
    const from = bound(rule.value);
    if (from === null) return;
    const next = rules[index + 1];
    const to = rule.valueTo ?? (next ? bound(next.value) : null);
    // Legacy: with upper bounds included, a class ending where the last one ended adds nothing.
    if (spec.includeUpperBound && lastUpper !== null && to === lastUpper) return;
    const first = index === 0;
    const last = index === rules.length - 1;
    const fromOp = first || !spec.includeUpperBound ? '>=' : '>';
    const toOp = last || spec.includeUpperBound ? '<=' : '<';
    let filter: FilterSpecification;
    if (to === from) filter = ['==', v, from];
    else if (to === null) filter = [fromOp, v, from] as FilterSpecification;
    else filter = ['all', [fromOp, v, from], [toOp, v, to]] as FilterSpecification;
    lastUpper = to;
    out.push({
      rule,
      index,
      filter,
      match: {
        range: [
          from,
          to,
          to === from || fromOp === '>=',
          to === null || to === from || toOp === '<=',
        ],
      },
    });
  });
  return out;
}

/** The layers drawing one rule: the geometry, a pattern over polygons, or an icon for points. */
function ruleLayers(
  spec: VectorSpec,
  ctx: LayerContext,
  rule: StyleRule,
  filter: FilterSpecification,
  key: string,
): LayerSpecification[] {
  const base = {
    source: ctx.source,
    'source-layer': ctx.sourceLayer,
    minzoom: spec.zoom.min,
    maxzoom: Math.max(spec.zoom.max, spec.zoom.min + 1),
    filter,
  };
  const color = ruleColor(rule);
  const sized = rule.size ?? DEFAULT_SIZE[spec.geometry];
  const sprite = rule.sprite ? ctx.sprite(rule.sprite) : null;
  const out: LayerSpecification[] = [];
  if (spec.geometry === 'point' && sprite) {
    out.push({
      ...base,
      id: `${ctx.prefix}${key}:icon`,
      type: 'symbol',
      layout: {
        'icon-image': sprite.image,
        // Legacy: the size is in pixels, the icon is scaled from its width.
        'icon-size': size(spec, sized / Math.max(1, sprite.width)),
        'icon-allow-overlap': true,
        'icon-anchor': 'bottom',
        // Legacy `showSymbolLabel`: the class label beside the icon.
        ...(spec.showSymbolLabel && {
          'text-field': symbolLabel(rule),
          'text-font': ['Noto Sans Medium'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 18, 20],
          'text-variable-anchor': ['bottom-left', 'bottom-right'],
          'text-radial-offset': 1.2,
          'text-justify': 'auto',
          'icon-optional': true,
        }),
      },
      paint: { 'icon-opacity': rule.opacity || 1, 'icon-color': color },
    });
    return out;
  }
  if (spec.geometry === 'polygon') {
    out.push({
      ...base,
      id: `${ctx.prefix}${key}:fill`,
      type: 'fill',
      paint: { 'fill-color': color, 'fill-outline-color': borderColor(spec, rule) },
    });
    if (sprite) {
      out.push({
        ...base,
        id: `${ctx.prefix}${key}:pattern`,
        type: 'fill',
        paint: {
          'fill-pattern': sprite.image,
          'fill-antialias': false,
          'fill-opacity': rule.opacity,
        },
      });
    }
    return out;
  }
  if (spec.geometry === 'line') {
    out.push({
      ...base,
      id: `${ctx.prefix}${key}:line`,
      type: 'line',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': color, 'line-width': size(spec, sized) },
    });
    return out;
  }
  out.push({
    ...base,
    id: `${ctx.prefix}${key}:circle`,
    type: 'circle',
    paint: { 'circle-color': color, 'circle-radius': size(spec, sized, 0.5) },
  });
  return out;
}

function legendItem(
  spec: VectorSpec,
  rule: StyleRule,
  isNull: boolean,
  filter: FilterSpecification,
  match: LegendMatch,
): LegendItem {
  return {
    filter,
    match,
    label: rule.label,
    value: String(rule.value),
    color: rule.color,
    fill: ruleColor(rule),
    border: spec.geometry === 'polygon' && spec.border.enable ? borderColor(spec, rule) : null,
    geometry: spec.geometry,
    sprite: rule.sprite,
    isNull,
  };
}

/**
 * The legend of a vector view, top to bottom: its classes, then the null
 * class (when it has a label). A class dropped from the map (a repeated
 * upper bound) keeps its row, with a filter matching nothing.
 */
export function vectorLegend(spec: VectorSpec): LegendItem[] {
  if (spec.custom || !spec.attribute) return [];
  const attribute = spec.attribute;
  const { withValue, nullOnes } = nullFilters(spec, attribute);
  const all = spec.rules.find((r) => r.value === 'all');
  let items: LegendItem[];
  if (all) {
    items = [legendItem(spec, all, false, withValue, { all: true })];
  } else {
    const classed = new Map(ruleFilters(spec, attribute, spec.rules).map((c) => [c.index, c]));
    items = spec.rules.map((r, i) => {
      const c = classed.get(i);
      return c
        ? legendItem(spec, r, false, ['all', withValue, c.filter] as FilterSpecification, c.match)
        : legendItem(spec, r, false, ['boolean', false], { none: true });
    });
  }
  if (!spec.hideNulls && spec.nulls && Object.keys(spec.nulls.label).length > 0)
    items.push(legendItem(spec, spec.nulls, true, nullOnes, nullMatch(spec)));
  return items;
}

/**
 * The null class for a table, as `nullFilters`: without a null value, the
 * features missing the attribute; with one, those holding it.
 */
function nullMatch(spec: VectorSpec): LegendMatch {
  const nullValue = spec.nulls?.value ?? '';
  if (nullValue === '') return { nulls: true };
  const sentinel = spec.numeric ? bound(nullValue) : null;
  return sentinel !== null
    ? { range: [sentinel, sentinel, true, true] }
    : { value: String(nullValue) };
}

/** The features of the null class, when the map draws it (kept by the numeric filter, as legacy). */
export function nullClassFilter(spec: VectorSpec): FilterSpecification | null {
  if (spec.custom || !spec.attribute || spec.hideNulls) return null;
  return nullFilters(spec, spec.attribute).nullOnes;
}

/** The styled attribute in a tile expression (`gid` may be the feature id). */
export const attributeOf = attr;
/** Whether a feature has the attribute. */
export const hasAttribute = has;

/** The MapLibre layers of a vector view, bottom to top, and its legend, top to bottom. */
export function vectorLayers(spec: VectorSpec, ctx: LayerContext): VectorLayers {
  if (spec.custom) {
    const c = spec.custom;
    const layer = {
      id: `${ctx.prefix}custom`,
      type: c.type,
      source: ctx.source,
      'source-layer': ctx.sourceLayer,
      minzoom: c.minzoom,
      maxzoom: Math.max(c.maxzoom, c.minzoom + 1),
      paint: c.paint,
      layout: c.layout,
      ...(c.filter ? { filter: c.filter } : {}),
    } as unknown as LayerSpecification;
    return { layers: [layer], legend: [] };
  }
  const attribute = spec.attribute;
  const all = spec.rules.find((r) => r.value === 'all');
  // No attribute or no rule: one style for every feature (legacy default).
  if (!attribute || (spec.rules.length === 0 && !all)) {
    const rule: StyleRule = {
      value: 'all',
      valueTo: null,
      color: ctx.fallbackColor,
      opacity: 0.7,
      size: null,
      sprite: null,
      label: {},
    };
    return { layers: ruleLayers(spec, ctx, rule, ['all'], 'all'), legend: [] };
  }
  const { withValue, nullOnes } = nullFilters(spec, attribute);
  const layers: LayerSpecification[] = [];
  // The null rule, at the bottom (legacy: shown unless hidden).
  if (!spec.hideNulls) {
    const nullRule: StyleRule = spec.nulls ?? {
      value: '',
      valueTo: null,
      color: '#a9a9a9',
      opacity: 0.5,
      size: 2,
      sprite: null,
      label: {},
    };
    layers.push(...ruleLayers(spec, ctx, nullRule, nullOnes, 'null'));
  }
  if (all) {
    layers.push(...ruleLayers(spec, ctx, all, withValue, 'all'));
  } else {
    const rules = spec.rules.filter((r) => r.value !== 'all');
    const drawn = ruleFilters(spec, attribute, rules).map((c) => ({
      ...c,
      filter: ['all', withValue, c.filter] as FilterSpecification,
    }));
    // Legacy draws the first rule on top unless `reverseLayer`; layers here go bottom to top.
    const order = spec.reverseLayer ? drawn : [...drawn].reverse();
    for (const d of order) layers.push(...ruleLayers(spec, ctx, d.rule, d.filter, `r${d.index}`));
  }
  return { layers, legend: vectorLegend(spec) };
}
