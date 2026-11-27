// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import { createViewFilters } from './filter-store';
import { NO_FILTER } from './filters';

describe('createViewFilters', () => {
  it('keeps changed views only, tells listeners, and forgets views switched off', () => {
    const f = createViewFilters();
    const listener = vi.fn();
    f.subscribe(listener);
    f.set('a', { opacity: 0.5 });
    f.set('b', { legend: [0] });
    expect(f.get('a')).toEqual({ ...NO_FILTER, opacity: 0.5 });
    expect([...f.getSnapshot().keys()]).toEqual(['a', 'b']);
    f.set('a', { opacity: 1 });
    expect(f.getSnapshot().has('a')).toBe(false);
    f.retain(new Set(['a']));
    expect(f.getSnapshot().size).toBe(0);
    f.retain(new Set());
    expect(listener).toHaveBeenCalledTimes(4);
  });
});
