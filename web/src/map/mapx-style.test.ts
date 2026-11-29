// SPDX-License-Identifier: GPL-3.0-or-later
// Tests of the MapX style port (web/src/mapx-style, MIT): data integrity,
// colour parsing, theme registry, interface variables, layer updates,
// label language, style resolution for MapLibre 6, and MapxStyle on a fake map.
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';

import { formatColor, parseColor, withAlpha } from '@/mapx-style/color';
import { UI_KEYS, uiVariables } from '@/mapx-style/css';
import { LABEL_LAYERS, labelExpression } from '@/mapx-style/language';
import { resolveLayers } from '@/mapx-style/layers';
import {
  BOUNDARY_LAYERS,
  isExpectedDemMiss,
  type MapLike,
  MapxStyle,
} from '@/mapx-style/MapxStyle';
import { buildStyle, DEM_TILES, VIEWS_ANCHOR_LAYER } from '@/mapx-style/style';
import {
  getTheme,
  listThemes,
  THEME_IDS,
  themeForIntegration,
  themeIdFor,
  toggleTheme,
  validateThemeColors,
} from '@/mapx-style/themes';

const BASE = 'https://assets.test/s3';

describe('colour', () => {
  it('parses the theme formats and rejects others', () => {
    expect(parseColor('rgb(17,176,248)')).toEqual({ r: 17, g: 176, b: 248, a: 1 });
    expect(parseColor('rgba(53,53,53,0.5)')).toEqual({ r: 53, g: 53, b: 53, a: 0.5 });
    expect(parseColor('rgb(255, 255, 0)')).toEqual({ r: 255, g: 255, b: 0, a: 1 });
    for (const bad of [
      '#fff',
      'red',
      'rgb(256,0,0)',
      'rgba(1,2,3)',
      'rgb(1,2,3,0.5)',
      'rgba(1,2,3,2)',
      '',
    ]) {
      expect(parseColor(bad)).toBeNull();
    }
  });

  it('formats and changes alpha', () => {
    expect(formatColor({ r: 1, g: 2, b: 3, a: 1 })).toBe('rgb(1, 2, 3)');
    expect(withAlpha('rgb(1,2,3)', 0)).toBe('rgba(1, 2, 3, 0)');
    expect(withAlpha('nope', 0.5)).toBeNull();
  });
});

describe('themes', () => {
  it('has the eight built-in themes, all valid and frozen', () => {
    expect(listThemes().map((t) => t.id)).toEqual([...THEME_IDS]);
    for (const t of listThemes()) {
      expect(validateThemeColors(t.colors)).toBe(true);
      expect(Object.isFrozen(t.colors.mx_ui_text)).toBe(true);
      expect(t.colors.mx_ui_text.font).toBe('Noto Sans');
    }
  });

  it('maps the dark / vegetation / water toggles to themes (board 06)', () => {
    expect(themeIdFor({ dark: false, tree: true, water: true })).toBe('color_light');
    expect(themeIdFor({ dark: true, tree: false, water: false })).toBe('classic_dark');
    expect(toggleTheme('color_light', 'dark')).toBe('color_dark');
    expect(toggleTheme('color_light', 'water')).toBe('tree_light');
    expect(toggleTheme('tree_light', 'tree')).toBe('classic_light');
    expect(toggleTheme('classic_dark', 'water')).toBe('water_dark');
    for (const id of THEME_IDS)
      for (const f of ['dark', 'tree', 'water'] as const)
        expect(toggleTheme(toggleTheme(id, f), f)).toBe(id);
  });

  it('rejects incomplete or invalid colours', () => {
    const colors = structuredClone(getTheme('color_light').colors) as Record<string, unknown>;
    expect(
      validateThemeColors({ ...colors, mx_ui_text: { visibility: 'visible', color: '#000' } }),
    ).toBe(false);
    delete colors.mx_map_water;
    expect(validateThemeColors(colors)).toBe(false);
  });

  it('gives integrations a copy with the mask hidden, leaving the built-in theme frozen', () => {
    const t = themeForIntegration('color_light');
    expect(t.colors.mx_map_mask.visibility).toBe('none');
    expect(t).not.toBe(getTheme('color_light'));
    expect(Object.isFrozen(getTheme('color_light').colors)).toBe(true);
  });
});

describe('interface variables', () => {
  it('gives every --mx_ui_* variable of color_light, as on board 01', () => {
    const v = uiVariables(getTheme('color_light').colors);
    expect(Object.keys(v)).toHaveLength(UI_KEYS.length + 1);
    expect(v['--mx_ui_text']).toBe('rgb(53, 53, 53)');
    expect(v['--mx_ui_text_faded']).toBe('rgba(53, 53, 53, 0.5)');
    expect(v['--mx_ui_link']).toBe('rgb(17, 176, 248)');
    expect(v['--mx_ui_highlighter']).toBe('rgb(255, 0, 255)');
    expect(v['--mx_ui_hidden']).toBe('rgba(2, 186, 253, 0)');
    expect(v['--mx_ui_font_text']).toMatch(/^"Noto Sans", /);
  });

  it('makes a hidden entry transparent and honours an explicit alpha', () => {
    const colors = structuredClone(getTheme('color_dark').colors);
    colors.mx_ui_border = { ...colors.mx_ui_border, visibility: 'none' };
    colors.mx_ui_link = { ...colors.mx_ui_link, alpha: 0.25 };
    const v = uiVariables(colors);
    expect(v['--mx_ui_border']).toMatch(/, 0\)$/);
    expect(v['--mx_ui_link']).toBe('rgba(17, 176, 248, 0.25)');
    expect(uiVariables(getTheme('color_dark').colors)['--mx_ui_highlighter']).toBe(
      'rgb(255, 255, 0)',
    );
  });
});

describe('style', () => {
  const style = buildStyle({ base: `${BASE}/` });

  it('is a valid MapLibre style with no placeholder left', () => {
    expect(validateStyleMin(style)).toEqual([]);
    expect(JSON.stringify(style)).not.toMatch(/__S3_BASE__|placeholder/);
  });

  it('reads the MapX layers and style assets from the asset base', () => {
    expect(style.sources.protomaps_basemap).toMatchObject({
      url: `pmtiles://${BASE}/layers/protomaps_basemap__v0.pmtiles`,
    });
    expect(style.sources.mapx_borders).toMatchObject({
      url: `pmtiles://${BASE}/layers/mapx_borders__v2.pmtiles`,
    });
    expect(style.sources.mapx_bathymetry).toMatchObject({
      url: `pmtiles://${BASE}/layers/bathymetry__v0.pmtiles`,
    });
    expect(style.glyphs).toBe(`${BASE}/style/v1/glyphs/{fontstack}/{range}.pbf`);
    expect(style.sprite).toEqual([
      { id: 'default', url: `${BASE}/style/v1/sprites/sprite` },
      { id: 'patterns', url: `${BASE}/style/v1/sprites/sprite_patterns` },
    ]);
  });

  it('uses native terrarium DEM tiles and leaves contours out (MapLibre 6)', () => {
    expect(style.sources.terrain_hillshade).toMatchObject({
      type: 'raster-dem',
      encoding: 'terrarium',
      tiles: [DEM_TILES],
    });
    expect(style.sources.contours).toBeUndefined();
    expect(style.layers.some((l) => l.id.startsWith('contour'))).toBe(false);
  });

  it('keeps the anchor where MapX views are inserted', () => {
    expect(style.layers.some((l) => l.id === VIEWS_ANCHOR_LAYER)).toBe(true);
  });

  it('only names layers that exist in the style', () => {
    const ids = new Set(style.layers.map((l) => l.id));
    const named = [
      ...resolveLayers(getTheme('color_light').colors).flatMap((u) => u.ids),
      ...LABEL_LAYERS,
      ...Object.values(BOUNDARY_LAYERS).flat(),
    ];
    expect(named.filter((id) => !ids.has(id) && !id.startsWith('contour'))).toEqual([]);
  });
});

describe('label language', () => {
  it('prefers the language, then English, then the native name', () => {
    expect(labelExpression('fr')).toEqual([
      'coalesce',
      ['get', 'name:fr'],
      ['get', 'name_fr'],
      ['get', 'name:en'],
      ['get', 'name_en'],
      ['get', 'name'],
    ]);
    expect(labelExpression('en')).toEqual([
      'coalesce',
      ['get', 'name:en'],
      ['get', 'name_en'],
      ['get', 'name'],
    ]);
    expect(labelExpression('zh')[1]).toEqual(['get', 'name:zh']);
    expect(labelExpression('zh')[2]).toEqual(['get', 'name:zh-Hans']);
  });
});

/** A map double recording what MapxStyle does to it (once/off as in MapLibre). */
function fakeMap(layers: readonly string[], loaded = true) {
  const handlers = new Map<string, { fn: () => void; once: boolean }[]>();
  const layout = new Map<string, unknown>();
  const paint = new Map<string, unknown>();
  const filters = new Map<string, unknown>();
  const calls = { projection: [] as unknown[], terrain: [] as unknown[], repaint: 0 };
  let styleLoaded = loaded;
  const known = new Set(layers);
  const add = (type: string, fn: () => void, once: boolean) =>
    handlers.set(type, [...(handlers.get(type) ?? []), { fn, once }]);
  const map = {
    on: (type: string, fn: () => void) => add(type, fn, false),
    once: (type: string, fn: () => void) => add(type, fn, true),
    off: (type: string, fn: () => void) =>
      handlers.set(
        type,
        (handlers.get(type) ?? []).filter((h) => h.fn !== fn),
      ),
    isStyleLoaded: () => styleLoaded,
    getLayer: (id: string) => (known.has(id) ? { id } : undefined),
    setPaintProperty: (id: string, k: string, v: unknown) => void paint.set(`${id}/${k}`, v),
    setLayoutProperty: (id: string, k: string, v: unknown) => void layout.set(`${id}/${k}`, v),
    getFilter: (id: string) => filters.get(id) ?? ['==', ['get', 'kind'], 'locality'],
    setFilter: (id: string, f: unknown) => void filters.set(id, f),
    setTerrain: (t: unknown) => void calls.terrain.push(t),
    setProjection: (p: unknown) => void calls.projection.push(p),
    triggerRepaint: () => void (calls.repaint += 1),
  };
  const emit = (type: string) => {
    const list = handlers.get(type) ?? [];
    handlers.set(
      type,
      list.filter((h) => !h.once),
    );
    for (const h of list) h.fn();
  };
  return {
    map: map as unknown as MapLike,
    layout,
    paint,
    filters,
    calls,
    emit,
    listeners: (type: string) => (handlers.get(type) ?? []).length,
    setStyleLoaded: (v: boolean) => void (styleLoaded = v),
    load: () => {
      styleLoaded = true;
      emit('style.load');
    },
  };
}

const ALL_LAYERS = buildStyle({ base: BASE }).layers.map((l) => l.id);
const mask = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ],
  ],
};
const okFetch = (async () => new Response(JSON.stringify(mask))) as typeof fetch;

describe('MapxStyle', () => {
  it('applies theme, language, UN boundaries and mask once the style loads', async () => {
    const f = fakeMap(ALL_LAYERS, false);
    const s = new MapxStyle({ base: BASE, theme: 'color_light', language: 'fr', fetch: okFetch });
    const attached = s.attachMap(f.map);
    expect(f.paint.size).toBe(0);
    f.load();
    await attached;
    await vi.waitFor(() => expect(f.filters.get('places_locality_capital')).toBeDefined());
    expect(f.paint.get('background/background-color')).toBe(
      getTheme('color_light').colors.mx_map_water.color,
    );
    expect(f.layout.get('country_un_0_label_0/text-field')).toEqual(labelExpression('fr'));
    expect(f.layout.get('boundary_un_1/visibility')).toBe('visible');
    expect(f.layout.get('boundary_osm/visibility')).toBe('none');
    expect(f.layout.get('wmo_borders_line/visibility')).toBe('none');
    expect(f.filters.get('places_locality_capital')).toEqual([
      'all',
      ['==', ['get', 'kind'], 'locality'],
      ['!', ['within', mask]],
    ]);
  });

  it('switches theme and language in place', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(f.map);
    expect(s.setTheme('water_dark')).toBe(true);
    expect(f.paint.get('earth/fill-color')).toBe(
      getTheme('water_dark').colors.mx_map_background.color,
    );
    s.setLanguage('ar');
    expect(f.layout.get('water-label-point/text-field')).toEqual(labelExpression('ar'));
    expect(s.getTheme().id).toBe('water_dark');
  });

  it('shows one boundary set at a time', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(f.map);
    s.setBoundaryType('wmo');
    expect(f.layout.get('wmo_borders_line/visibility')).toBe('visible');
    expect(f.layout.get('boundary_un_1/visibility')).toBe('none');
    s.setBoundaryType('none');
    expect(f.layout.get('wmo_borders_line/visibility')).toBe('none');
  });

  it('masks every country but the highlighted ones, through theme changes', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    s.setCountryHighlight(['che', 'FRA']);
    await s.attachMap(f.map);
    const filter = [
      'any',
      ['==', ['get', 'iso3code'], ''],
      ['!', ['in', ['get', 'iso3code'], ['literal', ['CHE', 'FRA']]]],
    ];
    expect(f.filters.get('country-code')).toEqual(filter);
    expect(f.layout.get('country-code/visibility')).toBe('visible');
    // The theme resolver sets the mask visibility; the highlight wins.
    s.setTheme('color_dark');
    expect(f.layout.get('country-code/visibility')).toBe('visible');
    s.setCountryHighlight(['WLD']);
    expect(f.layout.get('country-code/visibility')).toBe('none');
    expect(f.filters.get('country-code')).toEqual(['any']);
    s.setCountryHighlight([]);
    expect(f.layout.get('country-code/visibility')).toBe('none');
  });

  it('toggles satellite against hillshade, terrain and globe', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(f.map);
    s.setSatellite(true);
    expect(f.layout.get('satellite/visibility')).toBe('visible');
    expect(f.layout.get('hillshade/visibility')).toBe('none');
    s.setGlobe(true);
    s.setTerrain(true);
    expect(f.calls.projection.at(-1)).toEqual({ type: 'globe' });
    expect(f.calls.terrain.at(-1)).toEqual({ source: 'terrain', exaggeration: 1 });
  });

  it('restores label filters when the mask is turned off, and survives a failed fetch', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, fetch: okFetch });
    await s.attachMap(f.map);
    await vi.waitFor(() => expect(f.filters.get('places_locality_minor')).toBeDefined());
    s.setMask(false);
    expect(f.filters.get('places_locality_minor')).toEqual(['==', ['get', 'kind'], 'locality']);

    const g = fakeMap(ALL_LAYERS);
    const failing = new MapxStyle({
      base: BASE,
      fetch: (async () => new Response('', { status: 404 })) as typeof fetch,
    });
    await failing.attachMap(g.map);
    await new Promise((r) => setTimeout(r, 0));
    expect(g.filters.size).toBe(0);
  });

  it('resolves whenReady on the next idle and stops touching a detached map', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(f.map);
    const ready = s.whenReady(1000);
    f.emit('idle');
    await expect(ready).resolves.toBeUndefined();
    s.detachMap();
    f.paint.clear();
    s.setTheme('classic_dark');
    expect(f.paint.size).toBe(0);
  });

  it('applies changes at once after the first load, even while tiles load', async () => {
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(f.map);
    f.setStyleLoaded(false); // MapLibre 6: false again while sources load
    s.setTheme('tree_dark');
    s.setTheme('water_light');
    s.setLanguage('ru');
    expect(f.paint.get('earth/fill-color')).toBe(
      getTheme('water_light').colors.mx_map_background.color,
    );
    expect(f.layout.get('road-label/text-field')).toEqual(labelExpression('ru'));
  });

  it('keeps changes made before the first load and applies them with it', async () => {
    const f = fakeMap(ALL_LAYERS, false);
    const s = new MapxStyle({ base: BASE, mask: false });
    const attached = s.attachMap(f.map);
    s.setTheme('classic_dark');
    s.setGlobe(true);
    expect(f.paint.size).toBe(0);
    f.load();
    await attached;
    expect(f.paint.get('earth/fill-color')).toBe(
      getTheme('classic_dark').colors.mx_map_background.color,
    );
    expect(f.calls.projection.at(-1)).toEqual({ type: 'globe' });
  });

  it('settles attachMap and drops its listener when detached before the style loads', async () => {
    const f = fakeMap(ALL_LAYERS, false);
    const s = new MapxStyle({ base: BASE, mask: false });
    const attached = s.attachMap(f.map);
    s.detachMap();
    await expect(attached).resolves.toBeUndefined();
    expect(f.listeners('style.load')).toBe(0);
    expect(f.listeners('idle')).toBe(0);
  });

  it('replays terrain and globe on a reattached map', async () => {
    const s = new MapxStyle({ base: BASE, mask: false });
    await s.attachMap(fakeMap(ALL_LAYERS).map);
    s.setTerrain(true);
    s.setGlobe(true);
    const g = fakeMap(ALL_LAYERS);
    await s.attachMap(g.map);
    expect(g.calls.terrain.at(-1)).toEqual({ source: 'terrain', exaggeration: 1 });
    expect(g.calls.projection.at(-1)).toEqual({ type: 'globe' });
  });

  it('waits for the mask before whenReady resolves; aborts it when the mask is turned off', async () => {
    let release = () => {};
    let aborted = false;
    const slowFetch = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          aborted = true;
          reject(new DOMException('aborted', 'AbortError'));
        });
        release = () => resolve(new Response(JSON.stringify(mask)));
      })) as typeof fetch;
    const f = fakeMap(ALL_LAYERS);
    const s = new MapxStyle({ base: BASE, fetch: slowFetch });
    await s.attachMap(f.map);
    let done = false;
    void s.whenReady(1000).then(() => (done = true));
    f.emit('idle');
    await Promise.resolve();
    expect(done, 'not before the mask').toBe(false);
    release();
    await vi.waitFor(() => expect(f.filters.get('places_locality_capital')).toBeDefined());
    f.emit('idle');
    await vi.waitFor(() => expect(done).toBe(true));
    expect(f.calls.repaint).toBeGreaterThan(0);

    const g = fakeMap(ALL_LAYERS);
    const t = new MapxStyle({ base: BASE, fetch: slowFetch });
    await t.attachMap(g.map);
    t.setMask(false);
    expect(aborted).toBe(true);
  });

  it('reports option changes to subscribers (attribution follows satellite)', () => {
    const s = new MapxStyle({ base: BASE, mask: false });
    const seen: boolean[] = [];
    const off = s.subscribe((st) => seen.push(st.satellite));
    s.setSatellite(true);
    s.setSatellite(false);
    off();
    s.setSatellite(true);
    expect(seen).toEqual([true, false]);
  });

  it('keeps its own copy of a custom theme', async () => {
    const f = fakeMap(ALL_LAYERS);
    const custom = structuredClone(getTheme('color_light')) as ReturnType<typeof getTheme>;
    const s = new MapxStyle({ base: BASE, mask: false, theme: custom });
    await s.attachMap(f.map);
    custom.colors.mx_map_water = { ...custom.colors.mx_map_water, color: 'rgb(1,2,3)' };
    expect(s.getTheme().colors.mx_map_water.color).toBe(
      getTheme('color_light').colors.mx_map_water.color,
    );
  });

  it('never loads the RTL text plugin (MapLibre 6 shapes RTL itself)', async () => {
    const src = await import('@/mapx-style/MapxStyle.ts?raw');
    expect(src.default).not.toMatch(/setRTLTextPlugin\(/);
  });

  it('recognises the expected DEM miss over the sea', () => {
    expect(
      isExpectedDemMiss({
        error: { status: 404, message: 'https://tiles.mapterhorn.com/3/4/2.webp' },
      }),
    ).toBe(true);
    expect(
      isExpectedDemMiss({
        error: { status: 404, message: 'https://assets.test/s3/layers/x.pmtiles' },
      }),
    ).toBe(false);
    expect(
      isExpectedDemMiss({
        error: { status: 500, url: 'https://tiles.mapterhorn.com/404/4/2.webp' },
      }),
    ).toBe(false);
    expect(
      isExpectedDemMiss({ error: { status: 404, url: 'https://tiles.mapterhorn.com/3/4/2.webp' } }),
    ).toBe(true);
    expect(
      isExpectedDemMiss({
        error: { message: 'Not Found (404): https://tiles.mapterhorn.com/3/4/2.webp' },
      }),
    ).toBe(true);
  });
});

describe('MapxStyle state snapshot', () => {
  it('returns the same object until an option changes', () => {
    const s = new MapxStyle({ base: BASE, mask: false });
    const a = s.getState();
    expect(s.getState()).toBe(a);
    s.setGlobe(true);
    const b = s.getState();
    expect(b).not.toBe(a);
    expect(b.globe).toBe(true);
    expect(s.getState()).toBe(b);
  });
});
