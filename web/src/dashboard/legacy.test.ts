// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { decodeDashboard, heightOf, widthOf } from './legacy';

describe('stored MapX 1 dashboards', () => {
  it('keeps the place and size of each widget, never its script', () => {
    const d = decodeDashboard({
      layout: 'vertical',
      panel_init_close: true,
      modules: ['highcharts'],
      widgets: [
        { script: 'function handler(){}', width: 200, height: 150, source: 'layerClick' },
        { script: 'x', width: '500', height: 'y50', disabled: true },
        { script: 'y', width: 'x50', height: 400 },
      ],
    });
    expect(d).toEqual({
      layout: 'half-width',
      closed: true,
      widgets: [
        { key: 'legacy-0', kind: 'legacy', width: 'md', height: 'sm' },
        { key: 'legacy-2', kind: 'legacy', width: 'sm', height: 'xl' },
      ],
    });
    expect(JSON.stringify(d)).not.toContain('handler');
  });

  it('is nothing when disabled, empty or broken', () => {
    expect(decodeDashboard(undefined)).toBeNull();
    expect(decodeDashboard({ widgets: [] })).toBeNull();
    expect(decodeDashboard({ widgets: 'x' })).toBeNull();
    expect(decodeDashboard({ disabled: true, widgets: [{ script: 'x' }] })).toBeNull();
    expect(decodeDashboard({ widgets: [null, 3] })).toBeNull();
    expect(decodeDashboard({ widgets: [{}], layout: 'weird' })).toMatchObject({
      layout: 'fit',
      closed: false,
    });
  });

  it('puts legacy pixel sizes on the grid', () => {
    expect([50, 150, 200, 300, 450, 500, 800].map(widthOf)).toEqual([
      'sm',
      'sm',
      'md',
      'md',
      'lg',
      'lg',
      'full',
    ]);
    expect([50, 100, 150, 250, 300, 500].map(heightOf)).toEqual([
      'xs',
      'sm',
      'sm',
      'md',
      'lg',
      'xl',
    ]);
    expect(widthOf('nonsense')).toBe('md');
    expect(heightOf(-5)).toBe('sm');
  });
});
