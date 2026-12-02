// SPDX-License-Identifier: GPL-3.0-or-later
// Editable vector style model, legacy `data.style` codec, rules from the
// classes of the auto style (view_classes.rs), and the sprite index loader
// (web/src/mapx-style/assets.ts).
import type { MessageKey } from '@/i18n/translate';
import { spriteIndexUrl, svgUrl } from '@/mapx-style/assets';

import { paletteColors } from './palettes';
import { decodeVector, type GeometryKind, type VectorSpec } from './vector-style';

export interface StyleRuleDraft {
  /** Stable client-side key for React lists. */
  id: string;
  /** Editable value text (number, category, or `all`). */
  value: string;
  /** Original JSON primitive type for categorical values (`true`, `1`, `"1"` stay distinct). */
  valueType?: 'string' | 'number' | 'boolean';
  /** Optional upper bound text for numeric classes. */
  valueTo: string;
  /** 6-digit hex color (`#rrggbb`). */
  color: string;
  /** Opacity in `[0, 1]`. */
  opacity: number;
  /** Pixel size / line width, or null for geometry default. */
  size: number | null;
  /** Sprite id or empty string for none. */
  sprite: string;
  /** Multilingual labels by language tag. */
  label: Record<string, string>;
}

export interface StyleDraft {
  rules: StyleRuleDraft[];
  nulls: StyleRuleDraft;
  hideNulls: boolean;
  includeUpperBound: boolean;
  reverseLayer: boolean;
  showSymbolLabel: boolean;
  zoom: {
    min: number;
    max: number;
    factorMin: number;
    factorMax: number;
    exponent: number;
  };
  border: {
    enable: boolean;
    color: string;
    opacity: number;
    auto: boolean;
  };
  titleLegend: Record<string, string>;
  customJson: string;
}

export const DEFAULT_RULE_COLOR = '#2b83ba';
export const DEFAULT_NULL_COLOR = '#a9a9a9';
export const DEFAULT_BORDER_COLOR = '#000000';
/** Colour the renderer gives a stored rule without one (vector-style.ts): kept on decode. */
const RENDER_FALLBACK_COLOR = '#a9a9a9';

const HEX3 = /^#([0-9a-f]{3})$/i;
const HEX6 = /^#([0-9a-f]{6})$/i;

export function normalizeHex(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const s = raw.trim();
  const m6 = HEX6.exec(s);
  if (m6?.[1]) return `#${m6[1].toLowerCase()}`;
  const m3 = HEX3.exec(s);
  if (m3?.[1]) {
    const [r, g, b] = m3[1].toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return fallback;
}

export function isValidHex(raw: string): boolean {
  const s = raw.trim();
  return HEX6.test(s) || HEX3.test(s);
}

let nextId = 1;
export function makeRuleId(): string {
  return `rule-${nextId++}`;
}

export function defaultSizeFor(geometry: GeometryKind): number {
  return geometry === 'point' ? 7 : geometry === 'line' ? 2 : 1;
}

export function createEmptyRule(
  geometry: GeometryKind,
  color = DEFAULT_RULE_COLOR,
): StyleRuleDraft {
  return {
    id: makeRuleId(),
    value: '',
    valueTo: '',
    color,
    opacity: 0.7,
    size: defaultSizeFor(geometry),
    sprite: '',
    label: {},
  };
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const finiteNum = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : fallback;
};

const boolOf = (v: unknown, fallback = false): boolean =>
  v === true || v === 'true' ? true : v === false || v === 'false' ? false : fallback;

function decodeLabels(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k.startsWith('label_') && typeof v === 'string' && v.trim()) {
      out[k.slice('label_'.length)] = v.trim();
    }
  }
  return out;
}

function decodeRuleDraft(
  raw: unknown,
  geometry: GeometryKind,
  fallbackColor: string,
  allowEmptyValue: boolean,
): StyleRuleDraft | null {
  if (!isObject(raw)) return null;
  let value = '';
  let valueType: StyleRuleDraft['valueType'] = 'string';
  if (typeof raw.value === 'boolean') {
    value = String(raw.value);
    valueType = 'boolean';
  } else if (typeof raw.value === 'number' && Number.isFinite(raw.value)) {
    value = String(raw.value);
    valueType = 'number';
  } else if (typeof raw.value === 'string') {
    value = raw.value;
    valueType = 'string';
  }
  if (!allowEmptyValue && value.trim() === '') return null;

  const to = raw.value_to;
  const valueTo =
    typeof to === 'number' && Number.isFinite(to)
      ? String(to)
      : typeof to === 'string' && to.trim() !== '' && Number.isFinite(Number(to))
        ? to.trim()
        : '';

  const size =
    raw.size === undefined || raw.size === null || raw.size === ''
      ? null
      : Math.max(0, finiteNum(raw.size, defaultSizeFor(geometry)));

  const sprite =
    typeof raw.sprite === 'string' && raw.sprite.trim() && raw.sprite.trim() !== 'none'
      ? raw.sprite.trim()
      : '';

  return {
    id: makeRuleId(),
    value,
    valueType,
    valueTo,
    color: normalizeHex(raw.color, fallbackColor),
    opacity: Math.min(1, Math.max(0, finiteNum(raw.opacity, 0.5))),
    size,
    sprite,
    label: decodeLabels(raw),
  };
}

/** Decode legacy `view.data` into an editable `StyleDraft`. */
export function decodeStyleDraft(
  data: Record<string, unknown>,
  geometry: GeometryKind,
): StyleDraft {
  const style = isObject(data.style) ? data.style : {};
  const rulesRaw = Array.isArray(style.rules) ? style.rules : [];
  const rules = rulesRaw
    .map((r) => decodeRuleDraft(r, geometry, RENDER_FALLBACK_COLOR, false))
    .filter((r): r is StyleRuleDraft => r !== null);

  const nullsRaw = Array.isArray(style.nulls) ? style.nulls[0] : null;
  // None stored: the one the renderer draws (vector-style.ts), so saving keeps the map.
  const nulls = decodeRuleDraft(nullsRaw, geometry, DEFAULT_NULL_COLOR, true) ?? {
    id: 'null-rule',
    value: '',
    valueTo: '',
    color: DEFAULT_NULL_COLOR,
    opacity: 0.5,
    size: 2,
    sprite: '',
    label: {},
  };

  const zoom = isObject(style.zoomConfig) ? style.zoomConfig : {};
  const border = isObject(style.polygonBorderConfig) ? style.polygonBorderConfig : {};
  const titleLegend: Record<string, string> = {};
  if (isObject(style.titleLegend)) {
    for (const [k, v] of Object.entries(style.titleLegend)) {
      if (typeof v === 'string' && v.trim()) titleLegend[k] = v.trim();
    }
  }
  const custom =
    isObject(style.custom) && typeof style.custom.json === 'string' ? style.custom.json : '';

  return {
    rules,
    nulls,
    hideNulls: boolOf(style.hideNulls, false),
    includeUpperBound: boolOf(style.includeUpperBoundInInterval, false),
    reverseLayer: boolOf(style.reverseLayer, false),
    showSymbolLabel: boolOf(style.showSymbolLabel, false),
    zoom: {
      min: finiteNum(zoom.zoomMin, 0),
      max: finiteNum(zoom.zoomMax, 22),
      factorMin: finiteNum(zoom.sizeFactorZoomMin, 0),
      factorMax: finiteNum(zoom.sizeFactorZoomMax, 0),
      exponent: finiteNum(zoom.sizeFactorZoomExponent, 1),
    },
    border: {
      enable: boolOf(border.enable, false),
      color: normalizeHex(border.color, DEFAULT_BORDER_COLOR),
      opacity: Math.min(1, Math.max(0, finiteNum(border.opacity, 0.5))),
      auto: boolOf(border.enableAutoColor, false),
    },
    titleLegend,
    customJson: custom,
  };
}

function encodeRule(
  rule: StyleRuleDraft,
  numeric: boolean,
  isNullRule: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const trimmed = rule.value.trim();
  if (isNullRule) {
    if (trimmed === '') out.value = '';
    else if ((numeric || rule.valueType === 'number') && Number.isFinite(Number(trimmed)))
      out.value = Number(trimmed);
    else out.value = trimmed;
  } else if (trimmed === 'all') {
    out.value = 'all';
  } else if (numeric) {
    const n = Number(trimmed);
    out.value = Number.isFinite(n) ? n : trimmed;
  } else if (rule.valueType === 'boolean' && (trimmed === 'true' || trimmed === 'false')) {
    out.value = trimmed === 'true';
  } else if (rule.valueType === 'number' && trimmed !== '' && Number.isFinite(Number(trimmed))) {
    out.value = Number(trimmed);
  } else {
    out.value = rule.value;
  }
  if (!isNullRule && numeric && trimmed !== 'all' && rule.valueTo.trim() !== '') {
    const to = Number(rule.valueTo.trim());
    if (Number.isFinite(to)) out.value_to = to;
  }
  out.color = normalizeHex(rule.color, isNullRule ? DEFAULT_NULL_COLOR : DEFAULT_RULE_COLOR);
  out.opacity = Math.round(Math.min(1, Math.max(0, rule.opacity)) * 1000) / 1000;
  if (rule.size !== null && Number.isFinite(rule.size)) {
    out.size = Math.max(0, rule.size);
  }
  if (rule.sprite.trim() && rule.sprite.trim() !== 'none') {
    out.sprite = rule.sprite.trim();
  }
  for (const [lang, text] of Object.entries(rule.label)) {
    if (text.trim()) out[`label_${lang}`] = text.trim();
  }
  return out;
}

/** Encode a `StyleDraft` into the exact legacy `data.style` JSON object. */
export function encodeStyleDraft(draft: StyleDraft, numeric: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {
    rules: draft.rules.map((r) => encodeRule(r, numeric, false)),
    nulls: [encodeRule(draft.nulls, numeric, true)],
    hideNulls: draft.hideNulls,
    includeUpperBoundInInterval: draft.includeUpperBound,
    reverseLayer: draft.reverseLayer,
    showSymbolLabel: draft.showSymbolLabel,
    zoomConfig: {
      zoomMin: draft.zoom.min,
      zoomMax: draft.zoom.max,
      sizeFactorZoomMin: draft.zoom.factorMin,
      sizeFactorZoomMax: draft.zoom.factorMax,
      sizeFactorZoomExponent: draft.zoom.exponent,
    },
    polygonBorderConfig: {
      enable: draft.border.enable,
      enableAutoColor: draft.border.auto,
      color: normalizeHex(draft.border.color, DEFAULT_BORDER_COLOR),
      opacity: Math.round(Math.min(1, Math.max(0, draft.border.opacity)) * 1000) / 1000,
    },
  };
  const titles = Object.fromEntries(
    Object.entries(draft.titleLegend)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v !== ''),
  );
  if (Object.keys(titles).length > 0) out.titleLegend = titles;
  if (draft.customJson.trim()) out.custom = { json: draft.customJson };
  return out;
}

/** Build a live `VectorSpec` for instant map & legend preview from a `StyleDraft`. */
export function draftToVectorSpec(base: VectorSpec, draft: StyleDraft): VectorSpec {
  const synthetic: Record<string, unknown> = {
    source: { layerInfo: { name: base.source } },
    attribute: {
      name: base.attribute,
      type: base.attributeType ?? (base.numeric ? 'number' : 'string'),
      names: base.names,
    },
    geometry: { type: base.geometry },
    style: encodeStyleDraft(draft, base.numeric),
  };
  return decodeVector(synthetic) ?? base;
}

/** Which fields of a rule the API would refuse. */
export function ruleIssues(
  r: StyleRuleDraft,
  numeric: boolean,
): { value: boolean; valueTo: boolean; other: boolean } {
  const v = r.value.trim();
  const to = r.valueTo.trim();
  const badNumber = (s: string) => s !== '' && !Number.isFinite(Number(s));
  return {
    value: !v || v.length > 300 || (numeric && v !== 'all' && badNumber(v)),
    valueTo: numeric && v !== 'all' && badNumber(to),
    other:
      !isValidHex(r.color) ||
      (r.size !== null && (!Number.isFinite(r.size) || r.size < 0 || r.size > 500)),
  };
}

/** Validate a `StyleDraft` before saving; keys are section/field names. */
export function validateStyleDraft(
  draft: StyleDraft,
  numeric: boolean,
): Partial<Record<'rules' | 'customJson', MessageKey>> {
  const errors: Partial<Record<'rules' | 'customJson', MessageKey>> = {};
  if (
    draft.rules.length > 500 ||
    !isValidHex(draft.nulls.color) ||
    !isValidHex(draft.border.color) ||
    draft.zoom.min < 0 ||
    draft.zoom.min > 24 ||
    draft.zoom.max < 0 ||
    draft.zoom.max > 24 ||
    draft.zoom.exponent < 0.01 ||
    draft.zoom.exponent > 10
  ) {
    errors.rules = 'app_style_bad_style';
  } else if (
    draft.rules.some((r) => {
      const i = ruleIssues(r, numeric);
      return i.value || i.valueTo || i.other;
    })
  ) {
    errors.rules = 'app_style_bad_rules';
  }
  if (draft.customJson.trim()) {
    if (new TextEncoder().encode(draft.customJson).length > 65_536) {
      errors.customJson = 'app_style_bad_custom_json';
    } else {
      try {
        const parsed: unknown = JSON.parse(draft.customJson);
        if (!isObject(parsed)) errors.customJson = 'app_style_bad_custom_json';
      } catch {
        errors.customJson = 'app_style_bad_custom_json';
      }
    }
  }
  return errors;
}

// ── Rules from classes (auto style) ─────────────────────────────────────

export interface AutoStyleOptions {
  mode: 'colors' | 'sizes';
  palette: string;
  reverse: boolean;
  opacity: number;
  /** Colours mode: size of every class (points, lines). */
  size: number;
  /** Sizes mode: first and last class sizes, and the one colour. */
  sizeStart: number;
  sizeEnd: number;
  color: string;
  /** Keep the labels of the current rules, by position. */
  preserveLabels: boolean;
  language: string;
}

/** A class as the API gives it: a numeric range, or a category. */
export type ClassEntry =
  | { kind: 'range'; from: number; to: number; count: number }
  | { kind: 'value'; value: string; count: number };

const label = (n: number, language: string): string =>
  new Intl.NumberFormat(language, { maximumSignificantDigits: 6 }).format(n);

/** The rules of the classes, coloured by a palette or sized from start to end (legacy auto style). */
export function rulesFromClasses(
  classes: readonly ClassEntry[],
  opts: AutoStyleOptions,
  current: readonly StyleRuleDraft[] = [],
): StyleRuleDraft[] {
  const n = classes.length;
  const colors = opts.mode === 'colors' ? paletteColors(opts.palette, n, opts.reverse) : [];
  return classes.map((c, i) => {
    const size =
      opts.mode === 'sizes'
        ? n > 1
          ? Math.round((opts.sizeStart + ((opts.sizeEnd - opts.sizeStart) * i) / (n - 1)) * 100) /
            100
          : opts.sizeStart
        : opts.size;
    const kept = opts.preserveLabels ? current[i]?.label : undefined;
    const text =
      c.kind === 'range'
        ? `${label(c.from, opts.language)} – ${label(c.to, opts.language)}`
        : c.value;
    return {
      id: makeRuleId(),
      value: c.kind === 'range' ? String(c.from) : c.value,
      valueType: 'string',
      valueTo: c.kind === 'range' ? String(c.to) : '',
      color: opts.mode === 'colors' ? (colors[i] ?? DEFAULT_RULE_COLOR) : opts.color,
      opacity: opts.opacity,
      size,
      sprite: '',
      label: kept && Object.keys(kept).length > 0 ? { ...kept } : { [opts.language || 'en']: text },
    };
  });
}

// ── Sprite index ────────────────────────────────────────────────────────

export interface SpriteEntry {
  id: string;
  group: string;
  sprite: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sdf: boolean;
}

const spriteCache = new Map<string, Promise<SpriteEntry[]>>();

/** Fetch and cache `sprite-index.json` from the MapX asset store. */
export function loadSpriteIndex(
  assetBase: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<SpriteEntry[]> {
  const existing = spriteCache.get(assetBase);
  if (existing) return existing;
  const p = (async () => {
    try {
      const res = await fetchFn(spriteIndexUrl(assetBase));
      if (!res.ok) return [];
      const body: unknown = await res.json();
      if (!isObject(body) || !Array.isArray(body.icons)) return [];
      return body.icons.flatMap((raw): SpriteEntry[] => {
        if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id) return [];
        return [
          {
            id: raw.id,
            group: typeof raw.group === 'string' ? raw.group : '',
            sprite: typeof raw.sprite === 'string' ? raw.sprite : 'default',
            x: finiteNum(raw.x, 0),
            y: finiteNum(raw.y, 0),
            w: finiteNum(raw.w, 16),
            h: finiteNum(raw.h, 16),
            sdf: raw.sdf === true,
          },
        ];
      });
    } catch {
      return [];
    }
  })();
  spriteCache.set(assetBase, p);
  // A failed or empty read is not kept: the next picker opening tries again.
  void p.then((list) => {
    if (list.length === 0) spriteCache.delete(assetBase);
  });
  return p;
}

/** Filter sprites to the groups relevant for a geometry kind (legacy `schema_view_style.R`). */
export function filterSpritesForGeometry(
  sprites: readonly SpriteEntry[],
  geometry: GeometryKind,
): SpriteEntry[] {
  const allowed =
    geometry === 'point'
      ? new Set(['maki', 'geology'])
      : geometry === 'polygon'
        ? new Set(['pattern', 'patterns', 'geology'])
        : new Set<string>();
  // Lines draw colour and width only (vector-style.ts): no symbol to offer.
  if (allowed.size === 0) return [];
  return sprites.filter((s) => !s.group || allowed.has(s.group));
}

/** Symbols to offer for a geometry: id and image URL (MapX asset store). */
export function symbolOptions(
  sprites: readonly SpriteEntry[],
  geometry: GeometryKind,
  base: string,
): { id: string; src: string }[] {
  return filterSpritesForGeometry(sprites, geometry).flatMap((s) => {
    const src = base ? svgUrl(base, s.id) : null;
    return src ? [{ id: s.id, src }] : [];
  });
}
