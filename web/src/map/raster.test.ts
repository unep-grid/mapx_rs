// SPDX-License-Identifier: GPL-3.0-or-later
import { decodeRaster, rasterSource } from './raster';

const WMS =
  'https://datacore.unepgrid.ch/geoserver/wms?bbox={bbox-epsg-3857}&service=WMS&request=GetMap&layers=MAPX:x&width=512&height=512';

describe('decodeRaster', () => {
  it('reads the legacy raster source and passes its options on', () => {
    const spec = decodeRaster(
      {
        source: {
          type: 'raster',
          tiles: [
            WMS,
            WMS,
            'javascript:alert(1)',
            'not a url',
            'http://plain.example/{z}/{x}/{y}.png',
          ],
          tileSize: 256,
          scheme: 'tms',
          bounds: [5, 45, 11, 48],
          minzoom: 2,
          maxzoom: 12,
          legend: 'https://datacore.unepgrid.ch/geoserver/wms?request=GetLegendGraphic',
          legendTitles: { en: 'Solar', fr: 'Solaire', de: ' ' },
          useMirror: false,
        },
      },
      true,
    );
    expect(spec).toEqual({
      // An https page keeps https URLs only.
      tiles: [WMS],
      tileSize: 256,
      scheme: 'tms',
      bounds: [5, 45, 11, 48],
      minzoom: 2,
      maxzoom: 12,
      legend: 'https://datacore.unepgrid.ch/geoserver/wms?request=GetLegendGraphic',
      legendTitle: { en: 'Solar', fr: 'Solaire' },
      mirror: false,
    });
    if (!spec) throw new Error('spec');
    expect(rasterSource(spec)).toEqual({
      type: 'raster',
      tiles: [WMS],
      tileSize: 256,
      scheme: 'tms',
      minzoom: 2,
      maxzoom: 12,
      bounds: [5, 45, 11, 48],
    });
  });

  it('defaults as MapLibre does, keeps http on an http page, refuses unusable sources', () => {
    const spec = decodeRaster(
      { source: { tiles: ['http://plain.example/{z}/{x}/{y}.png'], bounds: [0, 50, 1, 40] } },
      false,
    );
    expect(spec).toMatchObject({
      tileSize: 512,
      scheme: 'xyz',
      bounds: null,
      minzoom: 0,
      maxzoom: 22,
    });
    expect(decodeRaster({})).toBeNull();
    expect(decodeRaster({ source: { tiles: ['ftp://x/{z}'] } }, false)).toBeNull();
    expect(
      decodeRaster({ source: { tiles: [WMS], legend: 'data:image/png;base64,x' } }, true)?.legend,
    ).toBeNull();
    expect(decodeRaster({ source: { tiles: [WMS], useMirror: true } }, true)?.mirror).toBe(true);
  });
});
