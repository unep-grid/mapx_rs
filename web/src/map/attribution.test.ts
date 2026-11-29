// SPDX-License-Identifier: GPL-3.0-or-later
import { buildStyle } from '@/mapx-style/style';

import { attributionsOf, MAPX_CREDIT, parseCredit } from './attribution';

describe('attribution', () => {
  it('parses style anchors into text and link, never HTML', () => {
    expect(parseCredit("<a href='https://www.gebco.net/'>© GEBCO</a>")).toEqual({
      text: '© GEBCO',
      href: 'https://www.gebco.net/',
    });
    expect(parseCredit('<a href="javascript:alert(1)">x</a>')).toEqual({ text: 'x', href: null });
    expect(parseCredit('<b></b>')).toBeNull();
  });

  it('credits MapX, OpenStreetMap, UN Geospatial and GEBCO for the default map', () => {
    const texts = attributionsOf(buildStyle({ base: 'https://a.test/s3' })).map((c) => c.text);
    expect(texts[0]).toBe(MAPX_CREDIT.text);
    expect(texts).toEqual(
      expect.arrayContaining([
        '© OpenStreetMap contributors',
        '© UN Geospatial',
        '© GEBCO',
        '© Mapterhorn',
      ]),
    );
    expect(texts).not.toContain('© Sentinel-2/EOX');
  });
});
