// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { capabilitiesUrl, legendUrl, serviceOk, tileUrl } from './wms';
import { MAX_LAYERS, parseCapabilities } from './wms-parse';

describe('WMS URLs', () => {
  const service = 'https://maps.example.org/geoserver/wms?map=cover&REQUEST=GetMap&layers=x';
  it('keep the service own parameters, replace the WMS ones', () => {
    expect(capabilitiesUrl(service)).toBe(
      'https://maps.example.org/geoserver/wms?map=cover&service=WMS&request=GetCapabilities&version=1.1.1',
    );
    const tile = tileUrl(service, 'cover:forest', 256);
    expect(tile).toContain('{bbox-epsg-3857}');
    expect(tile).toContain('layers=cover%3Aforest');
    expect(tile).toContain('srs=EPSG%3A3857');
    expect(tile).toContain('width=256');
    expect(tile).not.toMatch(/REQUEST=GetMap.*request=GetMap/);
    expect(legendUrl(service, 'cover:forest')).toBe(
      'https://maps.example.org/geoserver/wms?map=cover&service=WMS&version=1.1.1&request=GetLegendGraphic&layer=cover%3Aforest&format=image%2Fpng',
    );
  });

  it('ask https services only, without credentials', () => {
    expect(serviceOk('https://maps.example.org/wms')).toBe(true);
    for (const bad of [
      'http://maps.example.org/wms',
      'https://u:p@x.org/wms',
      'nope',
      'ftp://x.org',
    ])
      expect(serviceOk(bad)).toBe(false);
  });
});

describe('parseCapabilities', () => {
  it('lists named layers with a title and a box, parents first', () => {
    const xml = `<?xml version="1.0"?>
      <WMS_Capabilities xmlns="http://www.opengis.net/wms" version="1.3.0">
        <Capability><Layer>
          <Title>Root</Title>
          <EX_GeographicBoundingBox/>
          <Layer><Name>cover</Name><Title><![CDATA[Land cover]]></Title>
            <Layer><Name>cover:forest</Name><Title>Forest</Title></Layer>
          </Layer>
          <Layer><Name>no_title</Name></Layer>
          <Layer><Title>No name</Title></Layer>
        </Layer></Capability>
      </WMS_Capabilities>`;
    expect(parseCapabilities(xml)).toEqual([
      { name: 'cover', title: 'Land cover' },
      { name: 'cover:forest', title: 'Forest' },
    ]);
  });

  it('needs a box somewhere above a layer, reads prefixed tags, and refuses what is not XML', () => {
    expect(
      parseCapabilities('<Capability><Layer><Name>a</Name><Title>A</Title></Layer></Capability>'),
    ).toEqual([]);
    expect(
      parseCapabilities(
        '<wms:Capability xmlns:wms="x"><wms:Layer><wms:Name>a</wms:Name><wms:Title>A</wms:Title><wms:BoundingBox/></wms:Layer></wms:Capability>',
      ),
    ).toEqual([{ name: 'a', title: 'A' }]);
    expect(() => parseCapabilities('<html><body>Not found')).toThrow();
  });

  it('keeps at most MAX_LAYERS', () => {
    const one = '<Layer><Name>n</Name><Title>t</Title></Layer>';
    const xml = `<Capability><Layer><BoundingBox/>${one.repeat(MAX_LAYERS + 10)}</Layer></Capability>`;
    expect(parseCapabilities(xml)).toHaveLength(MAX_LAYERS);
  });
});
