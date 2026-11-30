// SPDX-License-Identifier: GPL-3.0-or-later
// The upload manager (docs/uploads.md, "Upload manager") against the stack:
// a publisher sends a GeoJSON of several chunks from the Toolbox, then a
// dropped local view from its card with an attribute picked; each import
// ends in the notification panel and its view joins the list. The dev seed
// removes what the dev accounts uploaded.
import type { Page } from '@playwright/test';

import { axeBuilder } from './lib/axe';
import { waitForMap } from './lib/map';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

test.skip(
  Boolean(process.env.MAPX_E2E_BASE_URL),
  'needs the e2e dev server; unset MAPX_E2E_BASE_URL',
);

const PROJECT = 'MX-DEV-PUBLIC';
const PUBLISHER = 'publisher@mapx.test';

/** A GeoJSON of `n` points, about 120 bytes each. */
function points(n: number): Buffer {
  const parts = ['{"type":"FeatureCollection","features":['];
  for (let i = 0; i < n; i++) {
    parts.push(
      `${i ? ',' : ''}{"type":"Feature","properties":{"kind":"k${i % 5}","n":${i}},"geometry":{"type":"Point","coordinates":[${(6 + (i % 1000) / 1000).toFixed(4)},${(46 + (i % 700) / 1000).toFixed(4)}]}}`,
    );
  }
  parts.push(']}');
  return Buffer.from(parts.join(''));
}

async function drop(page: Page, name: string, body: string): Promise<void> {
  await page.evaluate(
    ([n, b]) => {
      const region = document.querySelector('main');
      if (!region) throw new Error('no map region');
      const data = new DataTransfer();
      data.items.add(new File([b], n));
      for (const type of ['dragenter', 'dragover', 'drop'])
        region.dispatchEvent(
          new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
        );
    },
    [name, body] as const,
  );
}

test('a publisher uploads a large file from the Toolbox, and a local view from its card', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/?project=${PROJECT}`);
  await waitForMap(page);
  await signIn(page, PUBLISHER);

  // From the Toolbox: the manager, a file of several 8 MiB chunks.
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Add a source layer' }).click();
  const manager = page.locator('[data-slot="upload-manager"]');
  await expect(manager).toBeVisible();
  const big = points(170_000);
  expect(big.length).toBeGreaterThan(2 * 8 * 1024 * 1024);
  await manager.locator('[data-slot="upload-input"]').setInputFiles({
    name: 'e2e big points.geojson',
    mimeType: 'application/geo+json',
    buffer: big,
  });
  const item = manager.locator('[data-slot="upload-item"]').first();
  await item.getByText('Settings').click();
  await expect(item.getByRole('checkbox', { name: 'Automatically create a view' })).toBeChecked();
  const results = await axeBuilder(page).include('[data-slot="upload-manager"]').analyze();
  expect(results.violations).toEqual([]);
  await item.getByRole('button', { name: 'Send e2e big points' }).click();
  await expect(item).toHaveAttribute('data-state', 'sent', { timeout: 60_000 });
  // The import's end: in the notification panel.
  const notes = page.locator('[data-slot="notification-panel"] [data-slot="note"]');
  await expect(notes.filter({ hasText: 'e2e big points.geojson' }).first()).toHaveAttribute(
    'data-state',
    'done',
    { timeout: 90_000 },
  );
  await manager.getByRole('button', { name: 'Close', exact: true }).last().click();

  // A local view: its card's Upload opens the manager on it, its attributes to pick from.
  await page.getByRole('tab', { name: "Project's views" }).click();
  await drop(page, 'e2e lakes.geojson', points(20).toString());
  const views = page.getByRole('list', { name: "Project's views" });
  const card = views.getByRole('article', { name: 'e2e lakes' });
  await card.getByRole('button', { name: 'Upload to the project' }).click();
  await expect(manager).toBeVisible();
  const local = manager.locator('[data-slot="upload-item"]', { hasText: 'e2e lakes' });
  await expect(local.getByText('From the local view “e2e lakes” (WGS 84)')).toBeVisible();
  await local.getByText('Settings').click();
  await local.getByRole('combobox', { name: 'Attribute of the view' }).click();
  await local.getByRole('option', { name: 'n', exact: true }).click();
  await local.getByRole('button', { name: 'Send e2e lakes' }).click();
  await expect(notes.filter({ hasText: 'e2e lakes.geojson' }).first()).toHaveAttribute(
    'data-state',
    'done',
    { timeout: 60_000 },
  );
  // The new views are in the list (the server's, beside the local one).
  await expect(views.getByRole('article', { name: 'e2e big points' }).first()).toBeVisible({
    timeout: 15_000,
  });
  expect(errors).toEqual([]);
});
