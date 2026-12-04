// SPDX-License-Identifier: GPL-3.0-or-later
// Project browser (docs/projects.md) against the stack API, on the seeded
// dev projects (npm run stack:seed; the gate runs it): open the list, switch
// from MX-DEV-PUBLIC to MX-DEV-OPEN, back and forward, and axe on the dialog;
// the views list follows the project (the views of each caller: API tests).
import type { Page } from '@playwright/test';

import { signIn } from './lib/signin';
import { axeBuilder } from './lib/axe';
import { waitForMap } from './lib/map';
import { appErrors, expect, test } from './lib/test';

const PUBLIC = { id: 'MX-DEV-PUBLIC', title: 'Dev public project' };
const OPEN = { id: 'MX-DEV-OPEN', title: 'Dev open project' };

test('switches project from the list; URL and header follow back and forward', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText(PUBLIC.title);

  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog.getByRole('searchbox', { name: 'Search projects' }).fill('dev');
  const row = dialog.locator(`[data-project-id="${OPEN.id}"]`);
  await expect(row).toBeVisible();
  await expect(
    dialog.locator(`[data-project-id="${PUBLIC.id}"]`).getByRole('button', { name: PUBLIC.title }),
  ).toHaveAttribute('aria-current', 'true');
  expect(
    await axeBuilder(page)
      .include('[role="dialog"]')
      .analyze()
      .then((r) => r.violations.map((v) => v.id)),
  ).toEqual([]);

  await row.getByRole('button', { name: OPEN.title }).click();
  await expect(dialog).toBeHidden();
  await expect(heading).toHaveText(OPEN.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${OPEN.id}`));

  await page.goBack();
  await expect(heading).toHaveText(PUBLIC.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${PUBLIC.id}`));
  await page.goForward();
  await expect(heading).toHaveText(OPEN.title);
  await expect(page).toHaveURL(new RegExp(`[?&]project=${OPEN.id}`));
  expect(errors).toEqual([]);
});

test('lists the views of the current project that the caller reads', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  // A guest reads the public view only, not the members and publishers ones.
  await expect(viewToggle(page, /Dev public view/)).toBeVisible();
  await expect(viewToggle(page, /Dev (members|publishers) view/)).toHaveCount(0);
  // Its badges: public with complete metadata, not editable by a guest.
  const pub = viewToggle(page, /Dev public view/);
  await expect(pub).toHaveAccessibleDescription(/publicly available.*do not have editor rights/);
  await expect(pub).not.toHaveAccessibleDescription(/incomplete metadata/);

  const toggle = viewToggle(page, /Dev public view/);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog
    .locator(`[data-project-id="${OPEN.id}"]`)
    .getByRole('button', { name: OPEN.title })
    .click();
  await expect(viewToggle(page, /Dev open view/)).toBeVisible();
  await expect(viewToggle(page, /Dev public view/)).toHaveCount(0);
  // A new project starts with an empty map.
  await page.goBack();
  await expect(viewToggle(page, /Dev public view/)).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('a project opens with its map settings', async ({ page }) => {
  test.skip(
    Boolean(process.env.MAPX_E2E_BASE_URL),
    'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL',
  );
  const errors = appErrors(page);
  // A position in the URL wins for the first project.
  await page.goto(`/?project=${OPEN.id}#map=3/10/20`);
  await waitForMap(page);
  const read = () =>
    page.evaluate(() => {
      const map = window.__mapx_map;
      const style = window.__mapx_style;
      if (!map || !style) throw new Error('no map');
      const c = map.getCenter();
      return {
        zoom: Math.round(map.getZoom()),
        lat: Math.round(c.lat * 10) / 10,
        lng: Math.round(c.lng * 10) / 10,
        boundary: style.getState().boundary,
        mask: map.getLayoutProperty('country-code', 'visibility'),
        filter: JSON.stringify(map.getFilter('country-code')),
      };
    });
  await expect
    .poll(read)
    .toMatchObject({ zoom: 3, lat: 10, lng: 20, boundary: 'wmo', mask: 'visible' });
  expect((await read()).filter).toContain('ESP');

  // Another project, then back: the seeded position of MX-DEV-OPEN (Spain).
  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog
    .locator(`[data-project-id="${PUBLIC.id}"]`)
    .getByRole('button', { name: PUBLIC.title })
    .click();
  await expect.poll(read).toMatchObject({ boundary: 'un', mask: 'none' });
  await page.goBack();
  await expect
    .poll(read, { timeout: 10_000 })
    .toMatchObject({ zoom: 5, lat: 40.2, lng: -3.7, boundary: 'wmo', mask: 'visible' });
  expect(errors).toEqual([]);
});

/** The views list, a view's toggle (header button) by name, and its card. */
const viewList = (page: Page) => page.getByRole('list', { name: "Project's views" });
const viewToggle = (page: Page, name: RegExp) =>
  viewList(page).locator('[data-nav][aria-pressed]').filter({ hasText: name });
const viewCard = (page: Page, name: RegExp) =>
  viewList(page)
    .locator('[data-slot="view-item"]')
    .filter({ has: page.locator('[data-nav][aria-pressed]', { hasText: name }) });

test('a vector view draws its tiles with its style, and shows its legend', async ({ page }) => {
  test.skip(
    Boolean(process.env.MAPX_E2E_BASE_URL),
    'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL',
  );
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=7/46.5/7.2`);
  await waitForMap(page);
  const item = viewToggle(page, /Dev public view/);
  await item.click();
  await expect(item).toHaveAttribute('aria-pressed', 'true');
  const card = viewCard(page, /Dev public view/);
  await expect(card.getByRole('button', { name: 'City' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Glacier' })).toBeVisible();
  const drawn = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const map = window.__mapx_map;
          if (!map) throw new Error('no map');
          map.once('idle', () => {
            const ids = [
              'mx-view:MX-DEV-V-PUBLIC:r0:circle',
              'mx-view:MX-DEV-V-PUBLIC:r1:circle',
            ].filter((id) => map.getLayer(id));
            resolve(
              map
                .queryRenderedFeatures({ layers: ids })
                .map((f) => String(f.properties.name))
                .sort(),
            );
          });
          map.triggerRepaint();
        }),
    );
  await expect.poll(drawn, { timeout: 15_000 }).toEqual(['Aletsch', 'Bern', 'Geneva']);
  // A legend class filters the map: only the classes pressed show.
  await card.getByRole('button', { name: 'Glacier' }).click();
  await expect(card.getByRole('button', { name: 'City' })).toHaveAttribute('data-off', 'true');
  await expect.poll(drawn, { timeout: 15_000 }).toEqual(['Aletsch']);
  await expect(item).toHaveAttribute('aria-pressed', 'true');
  // Off by its toggle.
  await item.click();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__mapx_map?.getLayer('mx-view:MX-DEV-V-PUBLIC:r0:circle') !== undefined,
      ),
    )
    .toBe(false);
  expect(errors).toEqual([]);
});

test('a public view without source metadata: its badge opens the failed checks', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${OPEN.id}`);
  const item = viewToggle(page, /Dev raster view/);
  await expect(item).toHaveAccessibleDescription(/incomplete metadata/);
  const badge = viewCard(page, /Dev raster view/).locator('[data-badge="issue"]');
  await badge.click();
  const dialog = page.getByRole('dialog', { name: 'Metadata validation' });
  await expect(dialog.getByText('Missing license')).toBeVisible();
  expect(
    (await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(item).toHaveAttribute('aria-pressed', 'false');
  expect(errors).toEqual([]);
});

test('the settings of a view, inline in its card, filter its features by value from the source summary', async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.MAPX_E2E_BASE_URL),
    'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL',
  );
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=6/46.5/8`);
  await waitForMap(page);
  const item = viewToggle(page, /Dev public view/);
  await item.click();
  const card = viewCard(page, /Dev public view/);
  const settings = card.getByRole('button', { name: 'Settings' });
  await settings.click();
  await expect(settings).toHaveAttribute('aria-expanded', 'true');
  const section = card.locator('[data-slot="view-settings"]');
  // Values of the attribute, counted in the source.
  const city = section.getByRole('checkbox', { name: 'city', exact: true });
  await expect(city).toBeVisible();
  await expect(section.getByText('2', { exact: true })).toBeVisible();
  await city.click();
  const layer = 'mx-view:MX-DEV-V-PUBLIC:r0:circle';
  await expect
    .poll(() => page.evaluate((id) => JSON.stringify(window.__mapx_map?.getFilter(id)), layer))
    .toContain('"to-string"');
  expect(
    (await axeBuilder(page).include('[data-slot="view-item"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);
  await card.getByRole('button', { name: 'Reset the view' }).click();
  await expect
    .poll(() => page.evaluate((id) => JSON.stringify(window.__mapx_map?.getFilter(id)), layer))
    .not.toContain('"to-string"');
  expect(errors).toEqual([]);
});

test('the attribute table of a view: a window over the map, loaded from the API, following the legend filter', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  await viewToggle(page, /Dev public view/).click();
  const card = viewCard(page, /Dev public view/);
  await card.getByRole('button', { name: 'Attribute table' }).click();
  const table = page.getByRole('dialog', { name: /Attribute table Dev public view/ });
  await expect(table).toBeVisible();
  await expect(table.getByRole('status')).toHaveText('3 rows');
  await expect(table.getByText('Geneva')).toBeVisible();
  // The legend filter of the card reaches the table.
  await card.getByRole('button', { name: 'Glacier' }).click();
  await expect(table.getByRole('status')).toHaveText('1 rows');
  await expect(table.getByText('Aletsch')).toBeVisible();
  await expect(table.getByText('Geneva')).toHaveCount(0);
  expect(
    (await axeBuilder(page).include('[data-slot="attribute-table"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);
  await table.getByRole('button', { name: 'Close' }).first().click();
  await expect(table).toBeHidden();
  expect(errors).toEqual([]);
});

test('the attribute table shows values and names as text, never as markup', async ({ page }) => {
  const errors = appErrors(page);
  await page.route('**/api/projects/*/views/*/table?*', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        columns: [{ name: '<b id="t">x</b>', type: 'text' }],
        rows: [['<img id="c" src="x">']],
        total: 1,
      }),
    }),
  );
  await page.goto(`/?project=${PUBLIC.id}`);
  await viewToggle(page, /Dev public view/).click();
  await viewCard(page, /Dev public view/)
    .getByRole('button', { name: 'Attribute table' })
    .click();
  const table = page.getByRole('dialog', { name: /Attribute table Dev public view/ });
  await expect(table.getByText('<img id="c" src="x">')).toBeVisible();
  await expect(table.getByText('<b id="t">x</b>')).toBeVisible();
  await expect(page.locator('#c, #t')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the metadata of a view: a window from its badge, with the view, its source, its attributes and their values', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  const card = viewCard(page, /Dev public view/);
  await card.getByRole('button', { name: 'Display metadata' }).click();
  const win = page.getByRole('dialog', { name: /Metadata of the view Dev public view/ });
  await expect(win.getByRole('heading', { name: 'Summary of the view' })).toBeVisible();
  await expect(win.getByRole('row', { name: /View id MX-DEV-V-PUBLIC/ })).toBeVisible();
  await expect(win.getByRole('heading', { name: 'Summary of the source' })).toBeVisible();
  await expect(
    win.getByRole('link', { name: /data@mapx.test|Data/ }).or(win.getByText('data@mapx.test')),
  ).toHaveCount(1);
  await expect(win.getByRole('row', { name: /kind Kind of place/ })).toBeVisible();
  // The values of the styled attribute (the source summary).
  await expect(win.getByRole('heading', { name: 'Values of the styled attribute' })).toBeVisible();
  await expect(win.getByRole('region', { name: 'Metadata of the view' })).toBeVisible();
  await expect(win.getByRole('table', { name: 'Summary of the source' })).toBeVisible();
  await expect(win.getByRole('columnheader', { name: 'Count' })).toBeVisible();
  expect(
    (await axeBuilder(page).include('[data-slot="view-metadata"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(win).toBeHidden();
  expect(errors).toEqual([]);
});

test('a raster view draws its tiles and shows its legend image, full size on a click', async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.MAPX_E2E_BASE_URL),
    'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL',
  );
  const errors = appErrors(page);
  // The seeded raster view reads tiles.mapx.test: answered here with a 1×1 PNG.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
    'base64',
  );
  let tiles = 0;
  await page.route('https://tiles.mapx.test/**', (route) => {
    if (!route.request().url().endsWith('legend.png')) tiles += 1;
    return route.fulfill({
      status: 200,
      headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' },
      body: png,
    });
  });
  await page.goto(`/?project=${OPEN.id}#map=3/40/0`);
  await waitForMap(page);
  const item = viewToggle(page, /Dev raster view/);
  await item.click();
  await expect(item).toHaveAttribute('aria-pressed', 'true');
  const card = viewCard(page, /Dev raster view/);
  const legend = card.locator('[data-slot="view-legend-image"]');
  await expect(legend).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__mapx_map?.getLayer('mx-view:MX-DEV-V-RASTER:raster') !== undefined,
      ),
    )
    .toBe(true);
  await expect.poll(() => tiles).toBeGreaterThan(0);
  await legend.click();
  await expect(page.getByRole('dialog', { name: 'Legend' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: /Legend/ })).toBeFocused();
  expect(errors).toEqual([]);
});

test('the action bar of a view: zoom moves the map to the view; the keys of the card are its own', async ({
  page,
}) => {
  test.skip(
    Boolean(process.env.MAPX_E2E_BASE_URL),
    'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL',
  );
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=2/0/-100`);
  await waitForMap(page);
  const item = viewToggle(page, /Dev public view/);
  await item.click();
  const card = viewCard(page, /Dev public view/);
  const bar = card.getByRole('group', { name: /Tools of Dev public view/ });
  await expect(bar).toBeVisible();
  // Tab goes from the toggle to its metadata badge, then into the card.
  await item.focus();
  await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'Display metadata' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card.getByRole('button', { name: 'City' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(card.getByRole('button', { name: 'City' })).toBeFocused();
  await bar.getByRole('button', { name: 'Zoom to all features' }).click();
  await expect(item).toHaveAttribute('aria-pressed', 'true');
  // The seeded extent: Switzerland.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const c = window.__mapx_map?.getCenter();
          return c ? [Math.round(c.lng), Math.round(c.lat)] : null;
        }),
      { timeout: 10_000 },
    )
    .toEqual([8, 47]);
  expect(errors).toEqual([]);
});

test('a signed-in user can star and unstar a project in the project browser', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}`);
  await signIn(page, 'e2e-favorite@mapx.test');
  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog.getByRole('searchbox', { name: 'Search projects' }).fill('Dev open');
  const row = dialog.locator(`[data-project-id="${OPEN.id}"]`);
  const star = row.getByRole('button', { name: /favorites/i });
  await expect(star).toBeVisible();
  const was = (await star.getAttribute('aria-pressed')) === 'true';
  const req = page.waitForResponse(
    (r) => r.url().endsWith(`/api/projects/${OPEN.id}/favorite`) && r.status() === 204,
  );
  await star.click();
  await req;
  await expect(star).toHaveAttribute('aria-pressed', String(!was));

  // Restore original state cleanly.
  const undo = page.waitForResponse(
    (r) => r.url().endsWith(`/api/projects/${OPEN.id}/favorite`) && r.status() === 204,
  );
  await star.click();
  await undo;
  await expect(star).toHaveAttribute('aria-pressed', String(was));
  expect(errors).toEqual([]);
});
