// SPDX-License-Identifier: GPL-3.0-or-later
// How the 4D cube widgets name what they show: the layer's status, a place,
// the value of a sample.
import type { useI18n } from '@/i18n/context';
import type { PickedPoint } from '@/map/pick';

import type { ZartiglSnapshot } from '../../zartigl/runtime';

/** What the layer is doing, when it is not simply shown. */
export function statusText(
  s: ZartiglSnapshot | null,
  t: ReturnType<typeof useI18n>['t'],
): string | null {
  if (!s || s.phase === 'loading') return t('app_zartigl_loading');
  if (s.phase === 'fetching' && s.progress)
    return t('app_zartigl_fetching', {
      completed: String(s.progress.completed),
      total: String(s.progress.total),
    });
  return null;
}

/** `12.3° N, 45.6° W`. */
export function placeText(p: PickedPoint, language: string): string {
  const f = new Intl.NumberFormat(language, { maximumFractionDigits: 2 });
  const lat = `${f.format(Math.abs(p.lat))}° ${p.lat < 0 ? 'S' : 'N'}`;
  const lng = `${f.format(Math.abs(p.lng))}° ${p.lng < 0 ? 'W' : 'E'}`;
  return `${lat}, ${lng}`;
}

/** The value read at each sample: the one variable, or the speed of a vector field. */
export function valueOf(values: Readonly<Record<string, number>>): number {
  const keys = Object.keys(values);
  const key = keys.find((k) => /speed|magnitude/i.test(k)) ?? keys[0];
  const v = key === undefined ? Number.NaN : values[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : Number.NaN;
}
