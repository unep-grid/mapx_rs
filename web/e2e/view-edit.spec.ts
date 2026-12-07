// SPDX-License-Identifier: GPL-3.0-or-later
// The view editor (docs/views.md, "Editing a view") against the stack API:
// the seeded publisher e2e-editor@ edits MX-DEV-V-EDIT of MX-DEV-EDIT (npm
// run stack:seed brings it back to one version): the editor opens in the
// card, a new title is saved and read back after a reload, and a save from
// a version saved meanwhile is refused and read again.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';

import { axeBuilder } from './lib/axe';
import { mailpitReachable, mailpitUrl } from './lib/mailpit';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

const EDITOR = 'e2e-editor@mapx.test';
const PROJECT = 'MX-DEV-EDIT';
const VIEW = 'MX-DEV-V-EDIT';

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  const up = await mailpitReachable();
  const why = `Mailpit unreachable at ${mailpitUrl()}; npm run stack:up`;
  if (!up && process.env.MAPX_E2E_REQUIRE_MAILPIT === '1') throw new Error(why);
  test.skip(!up, why);
});

const card = (page: Page) => page.locator(`[data-slot="view-item"][data-view-id="${VIEW}"]`);

/** Picks a source in the window of its field: searched, chosen, applied. */
async function pickSource(
  page: Page,
  editor: import('@playwright/test').Locator,
  field: string,
  text: string,
  option: RegExp,
) {
  await editor.getByRole('group', { name: field }).getByRole('button', { name: 'Choose…' }).click();
  const picker = page.getByRole('dialog', { name: 'Select source' });
  await picker.getByRole('combobox').fill(text);
  await picker.getByRole('option', { name: option }).click();
  await picker.getByRole('button', { name: 'Select', exact: true }).click();
  await expect(picker).toBeHidden();
}

async function openEditor(page: Page) {
  const toggle = card(page).locator('[aria-pressed]').first();
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
  const edit = card(page).getByRole('button', { name: 'Edit this view' });
  await edit.click();
  // Its own window over the map, not in the list.
  return page.getByRole('dialog', { name: /^Edit view : / });
}

test('an editor saves a view and a stale save is refused', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, EDITOR);
  await page.goto(`/?project=${PROJECT}`);
  await expect(card(page)).toBeVisible();

  const editor = await openEditor(page);
  const title = editor.getByLabel('View title (English)');
  await expect(title).toHaveValue(/^Dev edit view/);
  expect(
    (await axeBuilder(page).include('[data-slot="view-editor"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);

  // A new title, saved: the window stays open on it; the card and a reload show it.
  const next = `Dev edit view ${randomUUID().slice(0, 8)}`;
  await title.fill(next);
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect(editor.getByText(/^Saved at /)).toBeVisible();
  await expect(card(page).getByText(next)).toBeVisible();
  await page.reload();
  await expect(card(page).getByText(next)).toBeVisible();

  // The source: another layer, searched; its geometry and attributes are read from it.
  const src = await openEditor(page);
  await expect(src.getByText('Polygon (n = 1)')).toBeVisible();
  await pickSource(page, src, 'Source layer', 'river', /Dev rivers/);
  await expect(src.getByText('Line (n = 2)')).toBeVisible();
  await src.getByRole('combobox', { name: 'Source attribute' }).click();
  await src.getByRole('option', { name: /^name\b/ }).click();
  await src.getByRole('button', { name: 'Save' }).click();
  await expect(src.getByText(/^Saved at /)).toBeVisible();
  // Read again after the save: the layer by its title.
  await expect(src.getByRole('group', { name: 'Source layer' }).getByRole('listitem')).toHaveText(
    /Dev rivers/,
  );

  // Someone saves meanwhile (another tab: the API, with the version read).
  const again = await openEditor(page);
  await expect(again.getByLabel('View title (English)')).toHaveValue(next);
  const other = `Dev edit view ${randomUUID().slice(0, 8)}`;
  const status = await page.evaluate(
    async ({ project, view, title }) => {
      const base = `/api/projects/${project}/views/${view}`;
      const form = await (await fetch(`${base}/edit`)).json();
      const v = form.view;
      const res = await fetch(base, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          versionId: v.versionId,
          title: { en: title },
          abstract: v.data.abstract ?? {},
          projects: v.data.projects ?? [],
          readers: v.readers,
          editorGroups: v.editorGroups,
          editors: form.editors.map((e: { id: string }) => e.id),
        }),
      });
      return res.status;
    },
    { project: PROJECT, view: VIEW, title: other },
  );
  expect(status).toBe(200);
  await again.getByLabel('View title (English)').fill(`${next} late`);
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(again.getByRole('alert')).toContainText('Someone saved this view');
  await again.getByRole('button', { name: 'Reload the view' }).click();
  await expect(again.getByLabel('View title (English)')).toHaveValue(other);
  // Members are searched on the server, in the window of their field (the
  // editor, the project's only member, was added by the save).
  const editors = again.getByRole('group', { name: 'Members with edit access' });
  await editors.getByRole('button', { name: `Remove ${EDITOR}` }).click();
  await editors.getByRole('button', { name: 'Choose…' }).click();
  const members = page.getByRole('dialog', { name: 'Select members' });
  await members.getByRole('combobox').fill('e2e-ed');
  await expect(members.getByRole('option', { name: new RegExp(EDITOR) })).toBeVisible();
  await members.getByRole('button', { name: 'Cancel' }).click();
  await expect(members).toBeHidden();
  // The footer's Close (the title bar has its own): the removed chip is not
  // saved, so the window asks first.
  await again.getByRole('button', { name: 'Close' }).last().click();
  await page
    .getByRole('alertdialog', { name: 'Changes are not saved.' })
    .getByRole('button', { name: 'Close without saving' })
    .click();
  await expect(again).toBeHidden();

  // The 409 of the stale save is an expected answer, not an app error.
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});

test('a raster view: tiles tested as images, WMS layers read by the browser, metadata linked', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, EDITOR);
  await page.goto(`/?project=${PROJECT}`);
  // A raster view: its tiles tested as images (answered here), its metadata linked.
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
    'base64',
  );
  await page.route('https://tiles.mapx.test/**', (route) =>
    route.fulfill({ status: 200, headers: { 'content-type': 'image/png' }, body: png }),
  );
  const rtCard = page.locator('[data-slot="view-item"][data-view-id="MX-DEV-V-EDIT-RT"]');
  await rtCard.locator('[aria-pressed]').first().click();
  await rtCard.getByRole('button', { name: 'Edit this view' }).click();
  const rt = page.getByRole('dialog', { name: /^Edit view : Dev edit raster/ });
  await expect(rt.getByLabel('URL of tiles endpoint')).toHaveValue(
    'https://tiles.mapx.test/{z}/{x}/{y}.png',
  );
  // The WMS configurator: the browser reads the service's layers (answered here, with CORS).
  // The context: the worker's requests too (page.route does not see them).
  await page.context().route('https://wms.mapx.test/**', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'content-type': 'application/xml', 'access-control-allow-origin': '*' },
      body: `<WMT_MS_Capabilities version="1.1.1"><Capability><Layer><Title>Root</Title>
        <BoundingBox SRS="EPSG:4326" minx="-180" miny="-90" maxx="180" maxy="90"/>
        <Layer><Name>dev:cover</Name><Title>Dev cover</Title></Layer>
      </Layer></Capability></WMT_MS_Capabilities>`,
    }),
  );
  await rt.getByText('WMS configurator').click();
  await rt.getByLabel('WMS service address (https)').fill('https://wms.mapx.test/wms');
  await rt.getByRole('button', { name: 'Get the layers' }).click();
  await expect(rt.getByText('WMS layers loaded: 1')).toBeVisible();
  await rt.getByRole('combobox', { name: 'WMS layer' }).fill('cover');
  await rt.getByRole('option', { name: /Dev cover/ }).click();
  await rt.getByRole('button', { name: 'Generate URLs' }).click();
  await expect(rt.getByLabel('URL of tiles endpoint')).toHaveValue(/layers=dev%3Acover/);
  // Back to the seeded tiles for the image test.
  await rt.getByLabel('URL of tiles endpoint').fill('https://tiles.mapx.test/{z}/{x}/{y}.png');
  await rt.getByLabel('URL of the legend (png)').fill('https://tiles.mapx.test/legend.png');
  await rt.getByRole('button', { name: 'Test', exact: true }).click();
  await expect(rt.getByText('Sample tile (zoom 0): Loaded')).toBeVisible();
  await expect(rt.getByText('Legend: Loaded')).toBeVisible();
  await pickSource(page, rt, 'Metadata source', 'raster', /Dev raster metadata/);
  await rt.getByRole('button', { name: 'Save' }).click();
  await expect(rt.getByText(/^Saved at /)).toBeVisible();
  await expect(rt.getByRole('group', { name: 'Metadata source' }).getByRole('listitem')).toHaveText(
    /Dev raster metadata/,
  );
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});

test('a developer edits the code of a custom code view in its own window', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, EDITOR);
  await page.goto(`/?project=${PROJECT}`);
  // A custom code view: its code in its own large window (the editor is a developer).
  const ccCard = page.locator('[data-slot="view-item"][data-view-id="MX-DEV-V-EDIT-CC"]');
  await ccCard.locator('[aria-pressed]').first().click();
  await ccCard.getByRole('button', { name: 'Edit code', exact: true }).click();
  const code = page.getByRole('dialog', { name: /^Edit code : Dev edit code/ });
  const script = code.getByRole('textbox', { name: 'Your script' });
  await expect(script).toContainText('onInit');
  await script.click();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('// e2e\n');
  await code.getByRole('button', { name: 'Save' }).click();
  await expect(code.getByText(/^Saved at /)).toBeVisible();
  await expect(script).toContainText('// e2e');
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});

test('a publisher creates a view from the Toolbox and deletes it, confirmed', async ({ page }) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, EDITOR);
  await page.goto(`/?project=${PROJECT}`);
  // A new view from the Toolbox: its editor opens; then it is deleted, confirmed.
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Create a new view' }).click();
  const create = page.getByRole('dialog', { name: 'Create a new view' });
  const fresh = `Dev new view ${randomUUID().slice(0, 8)}`;
  await create.getByLabel('View title').fill(fresh);
  await create.getByRole('button', { name: 'Create' }).click();
  const freshEditor = page.getByRole('dialog', { name: `Edit view : ${fresh}` });
  await expect(freshEditor.getByLabel('View title (English)')).toHaveValue(fresh);
  await freshEditor.getByRole('button', { name: 'Close' }).last().click();
  await page.getByRole('tab', { name: "Project's views" }).click();
  const freshCard = page.locator('[data-slot="view-item"]').filter({ hasText: fresh });
  await freshCard.locator('[aria-pressed]').first().click();
  await freshCard.getByRole('button', { name: 'Remove this view' }).click();
  const confirm = page.getByRole('dialog', { name: `Delete ${fresh}` });
  await confirm.getByRole('button', { name: 'Delete' }).click();
  await expect(freshCard).toHaveCount(0);
  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});

test('an editor edits a vector view style with live preview and persists across reload', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.goto('/');
  await signIn(page, EDITOR);
  await page.goto(`/?project=${PROJECT}`);
  await expect(card(page)).toBeVisible();

  const toggle = card(page).locator('[aria-pressed]').first();
  if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();

  await card(page).getByRole('button', { name: 'Set the style of this view' }).click();
  const win = page.getByRole('dialog', { name: /^Set the style of this view : / });
  await expect(win).toBeVisible();

  // Accessibility check on the style editor window.
  expect(
    (await axeBuilder(page).include('[data-slot="view-style-editor"]').analyze()).violations.map(
      (v) => v.id,
    ),
  ).toEqual([]);

  const ruleRows = win.locator('[data-slot="sortable-row"]');
  if ((await ruleRows.count()) < 2) {
    for (const value of ['all', '1']) {
      await win.getByRole('button', { name: 'Add rule' }).click();
      await win
        .getByLabel(/^(From|Value), rule \d+$/)
        .last()
        .fill(value);
    }
  }
  await win.getByLabel('Label, rule 1').fill('Live preview label');
  await win.getByLabel('Label, rule 2').fill('Second rule');

  // Drag the second rule above the first by its handle.
  const second = win.getByRole('button', { name: /^Move rule 2/ });
  const first = win.getByRole('button', { name: /^Move rule 1/ });
  const to = await first.boundingBox();
  await second.hover();
  await page.mouse.down();
  if (to) await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 6 });
  await page.mouse.up();
  await expect(win.getByLabel('Label, rule 1')).toHaveValue('Second rule');

  // Live preview immediately reflects the unsaved label in the view card legend.
  await expect(card(page).getByText('Live preview label')).toBeVisible();

  // Save and verify persistence across reload.
  await win.getByRole('button', { name: 'Save' }).click();
  await expect(win.getByText(/^Saved at /)).toBeVisible();

  await page.reload();
  await expect(card(page)).toBeVisible();
  const toggleAfter = card(page).locator('[aria-pressed]').first();
  if ((await toggleAfter.getAttribute('aria-pressed')) !== 'true') await toggleAfter.click();
  await expect(card(page).getByText('Live preview label')).toBeVisible();

  expect(errors.filter((e) => !e.includes('409'))).toEqual([]);
});
