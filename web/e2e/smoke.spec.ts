// SPDX-License-Identifier: GPL-3.0-or-later
// Smoke: the app shell renders and nothing is reported on the console.
import { appErrors, expect, test } from './lib/test';

test('app shell renders without console errors', async ({ page }) => {
  const errors = appErrors(page);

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
