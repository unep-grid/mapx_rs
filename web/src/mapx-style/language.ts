// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * Label language of the map. Labels prefer the requested language, then
 * English, then the native name. Both field conventions are read:
 * Protomaps (`name:fr`) and the UN borders (`name_fr`).
 */
import { PLACE_LABEL_LAYERS, WATER_LABEL_LAYERS } from './layers';

/** Every layer whose text is a translatable name (contour labels show elevation). */
export const LABEL_LAYERS = [
  'road-label',
  ...WATER_LABEL_LAYERS,
  ...PLACE_LABEL_LAYERS,
  'country_un_1_label_1',
  'country_un_0_label_99',
  'country_un_0_label_5',
  'country_un_0_label_4',
  'country_un_0_label_3',
  'country_un_0_label_2',
  'country_un_0_label_1',
  'country_un_0_label_0',
] as const;

type Get = ['get', string];
export type LabelExpression = ['coalesce', ...Get[]];

const get = (field: string): Get => ['get', field];

/** `text-field` expression for `lang` (ISO 639-1, e.g. "fr", "ar", "zh"). */
export function labelExpression(lang: string): LabelExpression {
  const english = [get('name:en'), get('name_en'), get('name')];
  if (lang === 'en') return ['coalesce', ...english];
  if (lang === 'zh')
    return ['coalesce', get('name:zh'), get('name:zh-Hans'), get('name_zh'), ...english];
  return ['coalesce', get(`name:${lang}`), get(`name_${lang}`), ...english];
}
