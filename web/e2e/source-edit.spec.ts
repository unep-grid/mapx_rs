// SPDX-License-Identifier: GPL-3.0-or-later
// Multi-user source attribute & geometry table editor e2e spec:
// Two independent browser contexts (e2e-editor@mapx.test and admin@mapx.test)
// open the same source (`mx_dev_edit_lakes` in `MX-DEV-EDIT`) and verify:
// 1. Real-time presence count (2 editors).
// 2. Autosave cell edit by A syncs live to B without reload.
// 3. Batch mode table lock by A shows read-only lock banner on B, then saves
//    and releases the lock.
// 4. Geometry edit (mock GeoJSON dialog) acquires geometry lock visible on B,
//    clears and restores geometry with live `__mx_geom_status` sync on B.
import { routeAssets } from './lib/assets';
import { mailpitReachable } from './lib/mailpit';
import { signIn } from './lib/signin';
import { appErrors, expect, test } from './lib/test';

async function openLakesEditor(page: import('@playwright/test').Page, email: string) {
  await page.goto('/');
  await signIn(page, email);
  await page.goto('/?project=MX-DEV-EDIT');
  await page.getByRole('tab', { name: 'Toolbox' }).click();
  await page.getByRole('button', { name: 'Edit vector source' }).click();

  const picker = page.getByRole('dialog');
  const combobox = picker.getByRole('combobox');
  await combobox.click();
  await combobox.fill('Dev lakes');
  await page.getByRole('option', { name: /Dev lakes/i }).click();
  await picker.getByRole('button', { name: 'Open table editor' }).click();

  const editorWin = page.getByRole('dialog', { name: 'Dev lakes' });
  await expect(editorWin).toBeVisible();
  await expect(editorWin.getByTestId('ws-status')).toContainText('Live (Autosave)');
  return editorWin;
}

test('two editors sync cells, locks, and geometry in real time', async ({ browser }) => {
  test.skip(!(await mailpitReachable()), 'needs Mailpit (the dev stack)');

  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  if (!process.env.MAPX_E2E_BASE_URL) {
    await routeAssets(pageA);
    await routeAssets(pageB);
  }
  const errorsA = appErrors(pageA);
  const errorsB = appErrors(pageB);

  try {
    const winA = await openLakesEditor(pageA, 'e2e-table-a@mapx.test');
    const winB = await openLakesEditor(pageB, 'e2e-table-b@mapx.test');

    // 1. Both editors see 2 connected members.
    await expect(winA.getByTestId('presence-badge')).toContainText('2');
    await expect(winB.getByTestId('presence-badge')).toContainText('2');

    // 2. Autosave cell edit by A propagates live to B.
    const nameCellA = winA.getByTestId('cell-1-name');
    await expect(nameCellA).toContainText('Leman');
    await nameCellA.dblclick();
    const inputA = winA.getByRole('textbox', { name: 'Edit name row 1' });
    await inputA.fill('Lac Leman');
    await inputA.press('Enter');
    await expect(winB.getByTestId('cell-1-name')).toContainText('Lac Leman');

    // 3. Batch mode acquires table lock; B sees lock banner; Save releases it.
    await winA.getByRole('button', { name: 'Batch mode (lock table)' }).click();
    await expect(winA.getByTestId('ws-status')).toContainText('Batch (locked)');
    await expect(winB.getByTestId('lock-banner')).toContainText('e2e-table-a@mapx.test');

    const depthCellA = winA.getByTestId('cell-1-depth');
    await depthCellA.dblclick();
    const depthInputA = winA.getByRole('textbox', { name: 'Edit depth row 1' });
    await depthInputA.fill('315');
    await depthInputA.press('Enter');

    await winA.getByRole('button', { name: 'Save (1)' }).click();
    await expect(winB.getByTestId('cell-1-depth')).toContainText('315');
    await expect(winB.getByTestId('lock-banner')).toHaveCount(0);

    // 4. Geometry edit (mock GeoJSON dialog) locks geometry and syncs status live.
    await winA.getByRole('button', { name: 'Edit geometry 1' }).click();
    const geomDialog = pageA.getByRole('dialog', { name: /Edit geometry/i });
    await expect(geomDialog).toBeVisible();
    await expect(winB.getByTestId('lock-banner')).toContainText('geometry');

    await geomDialog.getByRole('button', { name: 'Clear' }).click();
    await geomDialog.getByRole('button', { name: 'Save geometry' }).click();
    await expect(geomDialog).toHaveCount(0);
    await expect(winB.getByTestId('geom-cell-1')).toHaveAttribute('data-geom-status', 'null');
    await expect(winB.getByTestId('lock-banner')).toHaveCount(0);

    // Restore polygon geometry.
    await winA.getByRole('button', { name: 'Edit geometry 1' }).click();
    await expect(geomDialog).toBeVisible();
    await geomDialog.getByRole('button', { name: 'Sample Polygon' }).click();
    await geomDialog.getByRole('button', { name: 'Save geometry' }).click();
    await expect(geomDialog).toHaveCount(0);
    await expect(winB.getByTestId('geom-cell-1')).toHaveAttribute('data-geom-status', 'present');

    // 5. Schema & row operations sync live across both editors.
    await winA.getByRole('button', { name: 'Column', exact: true }).click();
    const addColDialog = pageA.getByRole('dialog', { name: 'Add column' });
    await expect(addColDialog).toBeVisible();
    await addColDialog.getByPlaceholder('e.g. notes_2026').fill('notes_e2e');
    await addColDialog.getByRole('button', { name: 'Add column' }).click();
    await expect(addColDialog).toHaveCount(0);
    await expect(winB.getByRole('button', { name: 'notes_e2e', exact: true })).toBeVisible();

    // Add a row and see it live in B, then delete it.
    await winA.getByRole('button', { name: 'Row', exact: true }).click();
    await expect(winB.getByTestId('cell-2-gid')).toBeVisible();
    await winA.getByRole('checkbox', { name: 'Select row 2' }).check();
    await winA.getByRole('button', { name: 'Delete (1)' }).click();
    await pageA.getByRole('alertdialog').getByRole('button', { name: 'Delete rows' }).click();
    await expect(winB.getByTestId('cell-2-gid')).toHaveCount(0);

    // Clean up added column.
    await winA.getByRole('button', { name: 'Column actions for notes_e2e' }).click();
    await pageA.getByRole('menuitem', { name: 'Remove column' }).click();
    await pageA.getByRole('alertdialog').getByRole('button', { name: 'Remove column' }).click();
    await expect(winB.getByRole('button', { name: 'notes_e2e', exact: true })).toHaveCount(0);

    expect(errorsA).toEqual([]);
    expect(errorsB).toEqual([]);
  } finally {
    await ctxA.close();
    await ctxB.close();
  }
});
