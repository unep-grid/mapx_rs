// SPDX-License-Identifier: GPL-3.0-or-later
// `test` for every spec: each page reads the map assets from the offline
// stand-in (assets.ts) before it navigates, and console errors caused only by
// absent offline assets (glyphs, sprites, terrain) are told apart from app errors.
import { test as base, type ConsoleMessage, expect, type Page } from '@playwright/test';

import { E2E_ASSET_BASE, routeAssets, THIRD_PARTY_HOSTS } from './assets';

export { expect };

/** A 404 of an asset that is absent offline: logged by the browser, not by the app. */
export function isOfflineAssetMiss(msg: ConsoleMessage): boolean {
  const url = msg.location().url;
  return (
    msg.text().startsWith('Failed to load resource') &&
    (url.startsWith(E2E_ASSET_BASE) || THIRD_PARTY_HOSTS.some((h) => url.startsWith(`https://${h}/`)))
  );
}

/** Collects console errors and page errors of the app (offline asset misses excluded). */
export function appErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isOfflineAssetMiss(msg)) errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  return errors;
}

export const test = base.extend({
  page: async ({ page }, provide) => {
    if (!process.env.MAPX_E2E_BASE_URL) await routeAssets(page);
    await provide(page);
  },
});
