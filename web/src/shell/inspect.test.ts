// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import {
  CLICK_PIXEL_MARGIN,
  featureColumnNames,
  inspectViewVectorAtPoint,
  type InspectMap,
} from './inspect';

describe('inspectViewVectorAtPoint', () => {
  it('queries all vector layers of a view with ±5px bbox and deduplicates by feature id', () => {
    const queryRenderedFeatures = vi.fn(() => [
      {
        id: 42,
        layer: { id: 'mx-view:v1:fill' },
        properties: { code: 'ZEA-298', parties: 'Mining Corp' },
      },
      {
        id: 42,
        layer: { id: 'mx-view:v1:outline' },
        properties: { code: 'ZEA-298', parties: 'Mining Corp' },
      },
      {
        id: 99,
        layer: { id: 'mx-view:v1:fill' },
        properties: { code: '12433', parties: 'Mineral Sarl' },
      },
    ]);

    const map: InspectMap = {
      getStyle: () => ({
        layers: [
          { id: 'mx-view:v1:fill', type: 'fill' },
          { id: 'mx-view:v1:outline', type: 'line' },
          { id: 'mx-view:v2:raster', type: 'raster' },
        ],
      }),
      getLayer: ((id: string) => ({ id })) as unknown as InspectMap['getLayer'],
      queryRenderedFeatures:
        queryRenderedFeatures as unknown as InspectMap['queryRenderedFeatures'],
    };

    const hits = inspectViewVectorAtPoint(map, [100, 50], 'v1');
    expect(queryRenderedFeatures).toHaveBeenCalledWith(
      [
        [100 - CLICK_PIXEL_MARGIN, 50 - CLICK_PIXEL_MARGIN],
        [100 + CLICK_PIXEL_MARGIN, 50 + CLICK_PIXEL_MARGIN],
      ],
      { layers: ['mx-view:v1:fill', 'mx-view:v1:outline'] },
    );
    expect(hits).toHaveLength(2);
    expect(hits[0]).toEqual({
      key: '42',
      featureId: 42,
      properties: { code: 'ZEA-298', parties: 'Mining Corp' },
    });
    expect(featureColumnNames(hits)).toEqual(['code', 'parties']);
  });

  it('ignores raster layers', () => {
    const queryRenderedFeatures = vi.fn(() => []);
    const map: InspectMap = {
      getStyle: () => ({ layers: [{ id: 'mx-view:r1:raster', type: 'raster' }] }),
      getLayer: ((id: string) => ({ id })) as unknown as InspectMap['getLayer'],
      queryRenderedFeatures:
        queryRenderedFeatures as unknown as InspectMap['queryRenderedFeatures'],
    };
    expect(inspectViewVectorAtPoint(map, [10, 10], 'r1')).toEqual([]);
    expect(queryRenderedFeatures).not.toHaveBeenCalled();
  });
});
