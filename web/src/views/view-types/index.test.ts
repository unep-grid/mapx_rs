// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { decodeView } from '../decode';
import { ITEM_TYPES, VIEW_TYPES, type ViewItem } from '../types';
import { can, capabilities, VIEW_TYPE_MODULES, vectorStyled, viewType } from '.';

const view = (type: string, data: Record<string, unknown> = {}): ViewItem => {
  const v = decodeView({ id: 'V', versionId: '1', projectId: 'P', type, data });
  if (!v) throw new Error('view');
  return v;
};

describe('view type registry', () => {
  it('has one module per listed type, under its own name', () => {
    expect(Object.keys(VIEW_TYPE_MODULES).sort()).toEqual([...ITEM_TYPES].sort());
    for (const type of ITEM_TYPES) expect(viewType(type).type).toBe(type);
  });

  it('decodes the payload of each stored type through its module', () => {
    const vt = view('vt', { source: { layerInfo: { name: 'mx_src' } }, attribute: { name: 'k' } });
    expect(vt.vector?.source).toBe('mx_src');
    expect(vt.raster).toBeNull();
    const rt = view('rt', { source: { tiles: ['https://t/{z}/{x}/{y}.png'] } });
    expect(rt.vector).toBeNull();
    for (const type of ['sm', 'cc']) {
      const v = view(type);
      expect([v.vector, v.raster]).toEqual([null, null]);
    }
  });

  it('only the stored types share and delete; only local views upload; extents from the API for vt and rt', () => {
    for (const type of VIEW_TYPES) {
      expect(can(view(type), 'share')).toBe(true);
      expect(can(view(type), 'delete')).toBe(true);
      expect(can(view(type), 'upload')).toBe(false);
    }
    expect(VIEW_TYPES.filter((t) => can(view(t), 'serverExtent'))).toEqual(['vt', 'rt']);
    const local = { ...view('vt'), type: 'gj' as const, vector: null };
    expect([...capabilities(local)]).toEqual(['zoom', 'reset', 'upload', 'removeLocal']);
  });

  it('says which types are not drawn yet', () => {
    expect(viewType('sm').notDrawn?.(view('sm'))).toBe('app_view_story_later');
    expect(viewType('cc').notDrawn?.(view('cc'))).toBe('app_view_code_later');
    expect(viewType('vt').notDrawn).toBeUndefined();
  });

  it('vector style: vt and vp, any string accepted', () => {
    expect(ITEM_TYPES.filter((t) => vectorStyled(t))).toEqual(['vt', 'vp']);
    expect(vectorStyled('toString')).toBe(false);
    expect(vectorStyled('xx')).toBe(false);
  });
});
