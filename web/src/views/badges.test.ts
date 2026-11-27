// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { viewBadges } from './badges';
import type { ViewItem } from './types';

const view = (over: Partial<ViewItem> = {}): ViewItem => ({
  id: 'V',
  versionId: '1',
  type: 'vt',
  title: {},
  collections: [],
  extent: null,
  isPublic: false,
  projectId: 'P',
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
  vector: null,
  raster: null,
  ...over,
});

describe('viewBadges', () => {
  it('a private own view: restricted, metadata, stats', () => {
    expect(viewBadges(view(), 'P')).toEqual(['restricted', 'metadata', 'stats']);
  });

  it('a public view with failing metadata, edited by the caller', () => {
    const check = { valid: false, issues: [] };
    expect(viewBadges(view({ isPublic: true, editable: true, metadataCheck: check }), 'P')).toEqual(['public', 'issue', 'editable', 'metadata', 'stats']);
  });

  it('valid metadata: no issue', () => {
    expect(viewBadges(view({ isPublic: true, metadataCheck: { valid: true, issues: [] } }), 'P')).toEqual(['public', 'restricted', 'metadata', 'stats']);
  });

  it('a temporary view (from the catalog): temporary, not shared', () => {
    expect(viewBadges(view({ projectId: 'Q', isPublic: true, temporary: true }), 'P')).toEqual(['public', 'temporary', 'metadata', 'stats']);
  });

  it('from another project: shared, never a lock', () => {
    expect(viewBadges(view({ projectId: 'Q', editable: true }), 'P')).toEqual(['shared', 'metadata', 'stats']);
  });

});
