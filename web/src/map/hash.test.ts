// SPDX-License-Identifier: GPL-3.0-or-later
import { DEFAULT_VIEW, formatMapHash, parseMapHash, withMapHash } from './hash';

describe('parseMapHash', () => {
  it('reads zoom, latitude and longitude', () => {
    expect(parseMapHash('#map=4.5/12.25/-70.5')).toEqual({
      zoom: 4.5,
      lat: 12.25,
      lng: -70.5,
      bearing: 0,
      pitch: 0,
    });
  });

  it('reads optional bearing and pitch', () => {
    expect(parseMapHash('#map=3/1/2/45/30')).toEqual({
      zoom: 3,
      lat: 1,
      lng: 2,
      bearing: 45,
      pitch: 30,
    });
    expect(parseMapHash('map=3/1/2/-90')).toEqual({
      zoom: 3,
      lat: 1,
      lng: 2,
      bearing: -90,
      pitch: 0,
    });
  });

  it('finds the map entry among other hash entries', () => {
    expect(parseMapHash('#view=abc&map=2/3/4')).toMatchObject({ zoom: 2, lat: 3, lng: 4 });
  });

  it.each([
    '',
    '#',
    '#map=',
    '#map=3/1',
    '#map=a/1/2',
    '#map=3/1/2/4/5/6',
    '#map=3//2',
    '#map=3/1/2/x',
    '#map=25/1/2',
    '#map=-1/1/2',
    '#map=3/91/2',
    '#map=3/-91/2',
    '#map=3/1/181',
    '#map=3/1/2/0/90',
    '#map=3/1/2/400',
    '#map=Infinity/1/2',
    '#map=1e2/1/2',
    '#other=1',
  ])('rejects %j', (hash) => {
    expect(parseMapHash(hash)).toBeNull();
  });
});

describe('formatMapHash', () => {
  it('writes zoom with two decimals and coordinates with a precision that follows zoom', () => {
    expect(formatMapHash({ zoom: 2, lat: 20.123456, lng: 10.987654, bearing: 0, pitch: 0 })).toBe(
      'map=2/20.1/11',
    );
    expect(formatMapHash({ zoom: 12.3456, lat: 46.2044, lng: 6.1432, bearing: 0, pitch: 0 })).toBe(
      'map=12.35/46.2044/6.1432',
    );
  });

  it('adds bearing and pitch only when set', () => {
    expect(formatMapHash({ zoom: 3, lat: 1, lng: 2, bearing: 45.04, pitch: 0 })).toBe(
      'map=3/1/2/45',
    );
    expect(formatMapHash({ zoom: 3, lat: 1, lng: 2, bearing: 0, pitch: 30.26 })).toBe(
      'map=3/1/2/0/30.3',
    );
  });

  it('wraps longitude into -180..180 and round-trips through the parser', () => {
    const text = formatMapHash({ zoom: 5, lat: -33.5, lng: 190, bearing: 0, pitch: 0 });
    expect(text).toBe('map=5/-33.5/-170');
    expect(parseMapHash(`#${text}`)).toEqual({
      zoom: 5,
      lat: -33.5,
      lng: -170,
      bearing: 0,
      pitch: 0,
    });
  });

  it('never writes negative zero', () => {
    expect(formatMapHash({ zoom: 1, lat: -0.0001, lng: -0.0001, bearing: -0.01, pitch: 0 })).toBe(
      'map=1/0/0',
    );
  });
});

describe('withMapHash', () => {
  it('sets or replaces the map entry and keeps the other entries', () => {
    const pos = { zoom: 1, lat: 2, lng: 3, bearing: 0, pitch: 0 };
    expect(withMapHash('', pos)).toBe('#map=1/2/3');
    expect(withMapHash('#map=9/9/9', pos)).toBe('#map=1/2/3');
    expect(withMapHash('#view=abc&map=9/9/9&x=1', pos)).toBe('#view=abc&map=1/2/3&x=1');
    expect(withMapHash('#view=abc', pos)).toBe('#view=abc&map=1/2/3');
  });
});

describe('DEFAULT_VIEW', () => {
  it('is a valid position', () => {
    expect(parseMapHash(`#${formatMapHash(DEFAULT_VIEW)}`)).toEqual(DEFAULT_VIEW);
  });
});

describe('round trip at every zoom', () => {
  // Near-zero values at high zoom must not turn into exponent notation (1e-7).
  const samples = [
    0, 1e-7, -1e-7, 3e-9, 0.123456789, -45.000000049, 89.99999999, -179.9999999, 12.5,
  ];
  for (let zoom = 0; zoom <= 24; zoom += 0.5) {
    it(`formats plain decimals the parser accepts at zoom ${zoom}`, () => {
      for (const lat of samples.filter((v) => Math.abs(v) <= 90)) {
        for (const lng of samples) {
          const text = formatMapHash({ zoom, lat, lng, bearing: lat, pitch: Math.abs(lng) % 85 });
          expect(text, text).not.toMatch(/e/i);
          const back = parseMapHash(`#${text}`);
          expect(back, text).not.toBeNull();
          expect(back?.zoom).toBeCloseTo(zoom, 2);
          expect(back?.lat).toBeCloseTo(lat, 0);
          expect(formatMapHash(back as NonNullable<typeof back>), text).toBe(text);
        }
      }
    });
  }
});
