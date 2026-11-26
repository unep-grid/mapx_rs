// SPDX-License-Identifier: GPL-3.0-or-later
// Smoke: the app shell renders and nothing is reported on the console.
import { expect, test } from '@playwright/test';

test('app shell renders without console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  const response = await page.goto('/');
  expect(response?.ok(), 'app responds with 2xx').toBe(true);

  // Landmark, not copy: the shell content changes with other slices.
  await expect(page.locator('#root')).not.toBeEmpty();
  await expect(page.getByRole('main')).toBeVisible();
  // Short settle for errors logged right after the first render (effects,
  // lazy chunks). No networkidle: it never settles if the app polls.
  await page.waitForTimeout(500);

  expect(errors, 'console errors').toEqual([]);
});
