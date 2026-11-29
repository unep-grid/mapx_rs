// SPDX-License-Identifier: GPL-3.0-or-later
// Helpers reading the live map through the e2e hook (window.__mapx_map).
import type { Page } from '@playwright/test';
import type { Map as MaplibreMap } from 'maplibre-gl';

import type { MapxStyle } from '../../src/mapx-style/MapxStyle';

declare global {
  interface Window {
    __mapx_map?: MaplibreMap;
    __mapx_style?: MapxStyle;
    __mapx_before?: MaplibreMap;
    __mapx_events?: string[];
  }
}

/**
 * Waits until the map reports its style and tiles loaded. Asks the map
 * itself, with a repaint request per poll: under a loaded CI machine the
 * browser can starve animation frames, and MapLibre then fires its 'load'
 * and 'idle' events late.
 */
export async function waitForMap(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      const map = window.__mapx_map;
      if (!map) return false;
      map.triggerRepaint();
      return map.loaded() && map.getLayer('background') !== undefined;
    },
    undefined,
    { timeout: 20_000, polling: 100 },
  );
}

/** Resolves once the map has rendered everything it has loaded. */
export async function idle(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const map = window.__mapx_map;
        if (!map) throw new Error('no map');
        map.once('idle', () => resolve());
        map.triggerRepaint();
      }),
  );
}

/** Colour of the map canvas pixel at a viewport fraction (default: centre), right after a frame. */
export async function mapPixel(page: Page, fx = 0.5, fy = 0.5): Promise<string> {
  await idle(page);
  return page.evaluate(
    ([x, y]) =>
      new Promise<string>((resolve) => {
        const map = window.__mapx_map;
        if (!map) throw new Error('no map');
        map.once('render', () => {
          const canvas = map.getCanvas();
          const out = document.createElement('canvas');
          out.width = 1;
          out.height = 1;
          const ctx = out.getContext('2d');
          if (!ctx) throw new Error('no 2d context');
          ctx.drawImage(
            canvas,
            Math.floor(canvas.width * x),
            Math.floor(canvas.height * y),
            1,
            1,
            0,
            0,
            1,
            1,
          );
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
          resolve(`rgb(${r}, ${g}, ${b})`);
        });
        map.triggerRepaint();
      }),
    [fx, fy] as const,
  );
}

/** `rgb(r, g, b)` of an opaque theme colour (`rgb(r,g,b)` as written in the theme JSON). */
export function rgb(themeColor: string): string {
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(themeColor);
  if (!m) throw new Error(`not an rgb colour: ${themeColor}`);
  return `rgb(${m[1]}, ${m[2]}, ${m[3]})`;
}
