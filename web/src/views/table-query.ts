// SPDX-License-Identifier: GPL-3.0-or-later
// Query of the attribute table of a view (docs/views.md, "Attribute
// table"): its page and sort, and its filters as the map applies them
// (filters.ts), in the terms of `GET /projects/{p}/views/{v}/table`.
import { vectorLegend } from '../map/vector-style';
import type { ViewFilterState } from './filters';
import type { ViewItem } from './types';

export interface TablePage {
  offset: number;
  limit: number;
  sort: string | null;
  desc: boolean;
}

export function tableQuery(
  view: ViewItem,
  state: ViewFilterState,
  page: TablePage,
): URLSearchParams {
  const q = new URLSearchParams();
  q.set('offset', String(page.offset));
  q.set('limit', String(page.limit));
  if (page.sort) q.set('sort', page.sort);
  if (page.desc) q.set('desc', '1');
  if (view.vector && state.legend.length > 0) {
    // On: classes that match nothing (a dropped class) match no row, as on the map.
    q.set('lx', '1');
    const legend = vectorLegend(view.vector);
    for (const i of state.legend) {
      const m = legend[i]?.match;
      if (!m) continue;
      if ('value' in m) q.append('lv', m.value);
      else if ('range' in m) {
        const [from, to, fromIn, toIn] = m.range;
        q.append('lr', `${from},${to ?? ''},${fromIn ? 1 : 0},${toIn ? 1 : 0}`);
      } else if ('all' in m) q.set('la', '1');
      else if ('nulls' in m) q.set('ln', '1');
    }
  }
  for (const v of state.values) q.append('v', v);
  if (state.numeric) {
    q.set('min', String(state.numeric[0]));
    q.set('max', String(state.numeric[1]));
  }
  if (state.time) {
    q.set('tfrom', String(state.time[0]));
    q.set('tto', String(state.time[1]));
  }
  return q;
}
