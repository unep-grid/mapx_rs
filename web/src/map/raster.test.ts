// SPDX-License-Identifier: GPL-3.0-or-later
import { decodeRaster, rasterSource } from './raster';

const WMS = 'https://datacore.unepgrid.ch/geoserver/wms?bbox={bbox-epsg-3857}&service=WMS&request=GetMap&layers=MAPX:x&width=512&height=512';

describe('decodeRaster', () => {
  it('reads the legacy raster source', () => {
    const spec = decodeRaster({
      source: {
        type: 'raster',
        tiles: [WMS, WMS, 'javascript:alert(1)', 'not a url'],
        tileSize: 512,
        legend: 'https://datacore.unepgrid.ch/geoserver/wms?request=GetLegendGraphic',
        legendTitles: { en: 'Solar', fr: 'Solaire', de: ' ' },
        useMirror: false,
      },
    });
    expect(spec).toEqual({
      tiles: [WMS],
      tileSize: 512,
      legend: 'https://datacore.unepgrid.ch/geoserver/wms?request=GetLegendGraphic',
      legendTitle: { en: 'Solar', fr: 'Solaire' },
      mirror: false,
    });
    if (!spec) throw new Error('spec');
    expect(rasterSource(spec)).toEqual({ type: 'raster', tiles: [WMS], tileSize: 512 });
  });

  it('refuses a source without usable tiles', () => {
    expect(decodeRaster({})).toBeNull();
    expect(decodeRaster({ source: { tiles: ['ftp://x/{z}'] } })).toBeNull();
    expect(decodeRaster({ source: { tiles: [WMS], legend: 'data:image/png;base64,x' } })?.legend).toBeNull();
  });
});
