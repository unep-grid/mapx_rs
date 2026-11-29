// SPDX-License-Identifier: GPL-3.0-or-later
import { decodeViews } from './decode';
import { viewExtent, zoomToExtent } from './tools';

const [stored, raster, vector] = decodeViews([
  {
    id: 'A',
    type: 'vt',
    data: { geometry: { extent: { lng1: 5.9, lat1: 45.8, lng2: 10.5, lat2: 47.8 } } },
  },
  {
    id: 'B',
    type: 'rt',
    data: { source: { tiles: ['https://t.example/{z}/{x}/{y}.png'], bounds: [0, 40, 10, 50] } },
  },
  { id: 'C', type: 'vt', data: { source: { layerInfo: { name: 'mx_src' } } } },
]);

describe('viewExtent', () => {
  it('uses the stored extent, then raster bounds, then the API', async () => {
    const fetchFn = vi.fn(async () => Response.json({ extent: [-120, -40, 6.14, 46.2] }));
    if (!stored || !raster || !vector) throw new Error('views');
    await expect(viewExtent(stored, 'P', fetchFn)).resolves.toEqual([5.9, 45.8, 10.5, 47.8]);
    await expect(viewExtent(raster, 'P', fetchFn)).resolves.toEqual([0, 40, 10, 50]);
    expect(fetchFn).not.toHaveBeenCalled();
    await expect(viewExtent(vector, 'P', fetchFn)).resolves.toEqual([-120, -40, 6.14, 46.2]);
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/P/views/C/extent', {
      credentials: 'same-origin',
    });
    await expect(viewExtent(vector, null, fetchFn)).resolves.toBeNull();
    await expect(
      viewExtent(
        vector,
        'P',
        vi.fn(async () => Response.json({ error: 'no_extent' }, { status: 404 })),
      ),
    ).resolves.toBeNull();
  });

  it('fits the map with padding and a zoom cap', () => {
    const map = { fitBounds: vi.fn() };
    zoomToExtent(map, [1, 2, 3, 4]);
    expect(map.fitBounds).toHaveBeenCalledWith(
      [
        [1, 2],
        [3, 4],
      ],
      { padding: 40, maxZoom: 16 },
    );
  });
});
