// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { sourceEditorStore } from './store';

describe('sourceEditorStore', () => {
  it('opens, focuses existing windows, and closes cleanly', () => {
    sourceEditorStore.closeAllForOtherProject(null);
    expect(sourceEditorStore.getSnapshot()).toHaveLength(0);

    sourceEditorStore.open('MX-P1', 'mx_lakes', 'Lakes');
    const first = sourceEditorStore.getSnapshot();
    expect(first).toHaveLength(1);
    expect(first[0]?.sourceId).toBe('mx_lakes');
    const req1 = first[0]?.request ?? 0;

    // Re-opening the same source bumps focusRequest without duplicating.
    sourceEditorStore.open('MX-P1', 'mx_lakes', 'Lakes renamed');
    const second = sourceEditorStore.getSnapshot();
    expect(second).toHaveLength(1);
    expect(second[0]?.request).toBeGreaterThan(req1);
    expect(second[0]?.title).toBe('Lakes renamed');

    // Multiple sources can stay open simultaneously.
    sourceEditorStore.open('MX-P1', 'mx_rivers', 'Rivers');
    expect(sourceEditorStore.getSnapshot()).toHaveLength(2);

    // Switching projects closes windows from the old project.
    sourceEditorStore.closeAllForOtherProject('MX-P2');
    expect(sourceEditorStore.getSnapshot()).toHaveLength(0);
  });
});
