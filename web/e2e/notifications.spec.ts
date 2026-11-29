// SPDX-License-Identifier: GPL-3.0-or-later
// The notification center (docs/design.md, "Notifications"): a file dropped
// on the map is one job; the panel opens on it by itself (no toast), with its
// steps, and closes again; kept after a reload, cleared; axe on the open
// panel. Against the stack.
import type { Page } from '@playwright/test';

import { axeBuilder } from './lib/axe';
import { waitForMap } from './lib/map';
import { appErrors, expect, test } from './lib/test';

const POINTS = JSON.stringify({
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Geneva' },
      geometry: { type: 'Point', coordinates: [6.14, 46.2] },
    },
  ],
});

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

test('a dropped file is one job in the notification panel, kept after a reload, then cleared', async ({
  page,
}) => {
  const errors = appErrors(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await waitForMap(page);
  await expect(page.getByRole('list', { name: "Project's views" })).toBeVisible({
    timeout: 15_000,
  });

  await drop(page, 'Cities.geojson', POINTS);
  // No toast: the panel opens on the job by itself, highlighted, and says it.
  const panel = page.getByRole('region', { name: 'Notifications', exact: true });
  const job = panel.locator('[data-slot="note"]').filter({ hasText: 'Cities added to the map' });
  await expect(job).toHaveAttribute('data-state', 'done');
  await expect(job).toHaveAttribute('data-revealed', 'true');
  await expect(job).toContainText('Cities.geojson: 1 features added');
  await expect(page.locator('[data-slot="toast-title"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="notification-status"]')).toContainText(
    'Cities added to the map',
  );
  await expect(page.getByRole('button', { name: 'Notifications' })).toHaveAttribute(
    'data-attached',
    'above',
  );
  const results = await axeBuilder(page).include('[data-slot="notification-panel"]').analyze();
  expect(results.violations).toEqual([]);
  // Untouched, it closes again.
  await page.mouse.move(1200, 400);
  await expect(panel).toHaveCount(0, { timeout: 15_000 });

  // Kept in this browser, seen.
  await page.reload();
  await waitForMap(page);
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(
    panel.locator('[data-slot="note"]').filter({ hasText: 'Cities added to the map' }),
  ).toBeVisible();
  await panel.getByRole('button', { name: 'Clear' }).click();
  await expect(panel.getByText('No notifications')).toBeVisible();

  // Tidy: the local view the drop added.
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  const card = page
    .getByRole('list', { name: "Project's views" })
    .getByRole('article', { name: 'Cities' });
  await card.locator('[aria-pressed]').first().click();
  await card.getByRole('button', { name: 'Remove from this browser' }).click();
  await expect(card).toHaveCount(0);
  expect(errors).toEqual([]);
});
