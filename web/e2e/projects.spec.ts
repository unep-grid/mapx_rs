// SPDX-License-Identifier: GPL-3.0-or-later
// Project browser (docs/projects.md) against the stack API, on the seeded
// dev projects (npm run stack:seed; the gate runs it): open the list, switch
// from MX-DEV-PUBLIC to MX-DEV-OPEN, back and forward, and axe on the dialog;
// the views list follows the project (the views of each caller: API tests).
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
  await expect(dialog.locator(`[data-project-id="${PUBLIC.id}"]`).getByRole('button', { name: PUBLIC.title })).toHaveAttribute('aria-current', 'true');
  expect(await axeBuilder(page).include('[role="dialog"]').analyze().then((r) => r.violations.map((v) => v.id))).toEqual([]);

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
  const tree = page.getByRole('tree', { name: "Project's views" });
  // A guest reads the public view only, not the members and publishers ones.
  await expect(tree.getByRole('treeitem', { name: /Dev public view/ })).toBeVisible();
  await expect(tree.getByRole('treeitem', { name: /Dev (members|publishers) view/ })).toHaveCount(0);
  // Its badges: public with complete metadata, not editable by a guest.
  const pub = tree.getByRole('treeitem', { name: /Dev public view/ });
  await expect(pub).toHaveAccessibleDescription(/publicly available.*do not have editor rights/);
  await expect(pub).not.toHaveAccessibleDescription(/incomplete metadata/);

  const toggle = tree.getByRole('treeitem', { name: /Dev public view/ });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');

  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog.locator(`[data-project-id="${OPEN.id}"]`).getByRole('button', { name: OPEN.title }).click();
  await expect(tree.getByRole('treeitem', { name: /Dev open view/ })).toBeVisible();
  await expect(tree.getByRole('treeitem', { name: /Dev public view/ })).toHaveCount(0);
  // A new project starts with an empty map.
  await page.goBack();
  await expect(tree.getByRole('treeitem', { name: /Dev public view/ })).toHaveAttribute('aria-checked', 'false');
  expect(errors).toEqual([]);
});

test('a project opens with its map settings', async ({ page }) => {
  test.skip(Boolean(process.env.MAPX_E2E_BASE_URL), 'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL');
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
  await expect.poll(read).toMatchObject({ zoom: 3, lat: 10, lng: 20, boundary: 'wmo', mask: 'visible' });
  expect((await read()).filter).toContain('ESP');

  // Another project, then back: the seeded position of MX-DEV-OPEN (Spain).
  await page.getByRole('button', { name: 'List of projects' }).click();
  const dialog = page.getByRole('dialog', { name: 'List of projects' });
  await dialog.locator(`[data-project-id="${PUBLIC.id}"]`).getByRole('button', { name: PUBLIC.title }).click();
  await expect.poll(read).toMatchObject({ boundary: 'un', mask: 'none' });
  await page.goBack();
  await expect.poll(read, { timeout: 10_000 }).toMatchObject({ zoom: 5, lat: 40.2, lng: -3.7, boundary: 'wmo', mask: 'visible' });
  expect(errors).toEqual([]);
});

test('a vector view draws its tiles with its style, and shows its legend', async ({ page }) => {
  test.skip(Boolean(process.env.MAPX_E2E_BASE_URL), 'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL');
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=7/46.5/7.2`);
  await waitForMap(page);
  const tree = page.getByRole('tree', { name: "Project's views" });
  const item = tree.getByRole('treeitem', { name: /Dev public view/ });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect(item).toHaveAccessibleDescription(/City.*Glacier/);
  const drawn = () =>
    page.evaluate(
      () =>
        new Promise<string[]>((resolve) => {
          const map = window.__mapx_map;
          if (!map) throw new Error('no map');
          map.once('idle', () => {
            const ids = ['mx-view:MX-DEV-V-PUBLIC:r0:circle', 'mx-view:MX-DEV-V-PUBLIC:r1:circle'].filter((id) => map.getLayer(id));
            resolve(map.queryRenderedFeatures({ layers: ids }).map((f) => String(f.properties.name)).sort());
          });
          map.triggerRepaint();
        }),
    );
  await expect.poll(drawn, { timeout: 15_000 }).toEqual(['Aletsch', 'Bern', 'Geneva']);
  // Off by its title: a click on the legend reads it, it does not toggle.
  await item.locator('[data-slot="view-legend"]').click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await item.locator('[data-slot="view-title"]').click();
  await expect
    .poll(() => page.evaluate(() => window.__mapx_map?.getLayer('mx-view:MX-DEV-V-PUBLIC:r0:circle') !== undefined))
    .toBe(false);
  expect(errors).toEqual([]);
});

test('a public view without source metadata: its badge opens the failed checks', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto(`/?project=${OPEN.id}`);
  const item = page.getByRole('tree', { name: "Project's views" }).getByRole('treeitem', { name: /Dev raster view/ });
  await expect(item).toHaveAccessibleDescription(/incomplete metadata/);
  await item.locator('[data-badge="issue"]').click();
  const dialog = page.getByRole('dialog', { name: 'Metadata validation' });
  await expect(dialog.getByText('Missing license')).toBeVisible();
  expect((await axeBuilder(page).include('[role="dialog"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(item).toBeFocused();
  await expect(item).toHaveAttribute('aria-checked', 'false');
  expect(errors).toEqual([]);
});

test('the settings of a view filter its features by legend class and by value, from the source summary', async ({ page }) => {
  test.skip(Boolean(process.env.MAPX_E2E_BASE_URL), 'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL');
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=6/46.5/8`);
  await waitForMap(page);
  const item = page.getByRole('tree', { name: "Project's views" }).getByRole('treeitem', { name: /Dev public view/ });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await item.focus();
  await page.keyboard.press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Settings' }).click();
  const panel = page.getByRole('dialog', { name: 'Settings' });
  // Values of the attribute, counted in the source.
  const city = panel.getByRole('checkbox', { name: 'city', exact: true });
  await expect(city).toBeVisible();
  await expect(panel.getByText('2', { exact: true })).toBeVisible();
  await city.click();
  const layer = 'mx-view:MX-DEV-V-PUBLIC:r0:circle';
  await expect
    .poll(() => page.evaluate((id) => JSON.stringify(window.__mapx_map?.getFilter(id)), layer))
    .toContain('"to-string"');
  // A legend class: the other one is dimmed in the card.
  await panel.getByRole('checkbox', { name: 'Glacier', exact: true }).click();
  await expect(item.locator('[data-off]')).toHaveCount(1);
  expect((await axeBuilder(page).include('[data-slot="view-settings"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  await panel.getByRole('button', { name: 'Reset the view' }).click();
  await expect.poll(() => page.evaluate((id) => JSON.stringify(window.__mapx_map?.getFilter(id)), layer)).not.toContain('"to-string"');
  await page.keyboard.press('Escape');
  await expect(item).toBeFocused();
  expect(errors).toEqual([]);
});

test('a raster view draws its tiles and shows its legend image', async ({ page }) => {
  test.skip(Boolean(process.env.MAPX_E2E_BASE_URL), 'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL');
  const errors = appErrors(page);
  // The seeded raster view reads tiles.mapx.test: answered here with a 1×1 PNG.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  let tiles = 0;
  await page.route('https://tiles.mapx.test/**', (route) => {
    if (!route.request().url().endsWith('legend.png')) tiles += 1;
    return route.fulfill({ status: 200, headers: { 'content-type': 'image/png', 'access-control-allow-origin': '*' }, body: png });
  });
  await page.goto(`/?project=${OPEN.id}#map=3/40/0`);
  await waitForMap(page);
  const item = page.getByRole('tree', { name: "Project's views" }).getByRole('treeitem', { name: /Dev raster view/ });
  await item.click();
  await expect(item).toHaveAttribute('aria-checked', 'true');
  await expect(item).toHaveAccessibleDescription(/Dev raster legend/);
  await expect(item.locator('[data-slot="view-legend-image"] img')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__mapx_map?.getLayer('mx-view:MX-DEV-V-RASTER:raster') !== undefined)).toBe(true);
  await expect.poll(() => tiles).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('the tools of a view: Shift+F10 opens them, zoom moves the map to the view', async ({ page }) => {
  test.skip(Boolean(process.env.MAPX_E2E_BASE_URL), 'needs the e2e dev server (map hook); unset MAPX_E2E_BASE_URL');
  const errors = appErrors(page);
  await page.goto(`/?project=${PUBLIC.id}#map=2/0/-100`);
  await waitForMap(page);
  const item = page.getByRole('tree', { name: "Project's views" }).getByRole('treeitem', { name: /Dev public view/ });
  // On: its settings are in the menu too.
  await item.click();
  await item.focus();
  const checked = await item.getAttribute('aria-checked');
  await page.keyboard.press('Shift+F10');
  const menu = page.getByRole('menu', { name: /Tools of Dev public view/ });
  await expect(menu).toBeVisible();
  expect((await axeBuilder(page).include('[role="menu"]').analyze()).violations.map((v) => v.id)).toEqual([]);
  // Keys of the menu stay in the menu: they neither move in the tree nor toggle the view.
  await expect(menu.getByRole('menuitem', { name: 'Zoom to all features' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('menuitem', { name: 'Zoom to all features' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(menu).toBeHidden();
  await expect(item).toHaveAttribute('aria-checked', checked ?? 'false');
  await expect(item).toBeFocused();
  // The seeded extent: Switzerland.
  await expect
    .poll(() => page.evaluate(() => {
      const c = window.__mapx_map?.getCenter();
      return c ? [Math.round(c.lng), Math.round(c.lat)] : null;
    }), { timeout: 10_000 })
    .toEqual([8, 47]);
  expect(errors).toEqual([]);
});
