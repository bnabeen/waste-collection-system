import { test, expect } from '@playwright/test';
import { mockApi } from './mockApi';

test.beforeEach(async ({ page }) => { await mockApi(page); });

test('all seven pages render with local SVGs (plus map tiles) and no browser errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  for (const name of ['Overview', 'Reports', 'Collections', 'Routes', 'Users', 'Analytics', 'Settings']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.locator('img').evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    await page.evaluate(() => document.fonts.ready);
    const assets = await page.locator('img:not(.street-map img)').evaluateAll(imgs => imgs.map(img => ({ src: new URL(img.src).pathname, width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight })));
    for (const asset of assets) {
      expect(asset.src).toMatch(/^\/assets\/.+\.svg$/);
      expect(Math.abs(asset.width - asset.naturalWidth), asset.src).toBeLessThan(0.02);
      expect(Math.abs(asset.height - asset.naturalHeight), asset.src).toBeLessThan(0.02);
    }
    await page.screenshot({ path: `test-results/screenshots/${name.toLowerCase()}-desktop.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('reports load from the API and go through verify, assign and close', async ({ page }) => {
  await page.goto('/reports');
  // Highest priority first: only R-0002 is verified, so it leads and is selected, with its score explained.
  await expect(page.getByRole('row').nth(1)).toContainText('R-0002');
  const breakdown = page.getByRole('table', { name: 'Priority score breakdown' });
  await expect(breakdown).toContainText('Urgency');
  await expect(breakdown.getByRole('row').last()).toContainText('40.2'); // 0.30·0.6 + 0.20·0.66 + 0.15·0.6
  await page.getByLabel('Filter by ward').selectOption('Ward A');
  await expect(page.getByRole('button', { name: 'Select R-0002' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Select R-0001' }).click();
  await expect(page.getByText('Construction waste dumped beside the canal.')).toBeVisible();
  await expect(page.getByText('Resident 01 (9800000001)', { exact: false })).toBeVisible();
  // Assigning comes only after verification.
  await expect(page.getByRole('button', { name: 'Assign collector' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await page.getByLabel('Urgency').selectOption('4 · High');
  await page.getByRole('button', { name: 'Verify report' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 verified.' })).toBeVisible();
  await expect(page.getByText('Verified · urgency 4')).toBeVisible();
  // Verification gives a score (urgency 4, medium amount, illegal dumping): 0.30·0.8 + 0.20·0.66 + 0.15·0.9 = 50.7
  await expect(page.getByRole('table', { name: 'Priority score breakdown' }).getByRole('row').last()).toContainText('50.7');

  await page.getByRole('button', { name: 'Assign collector' }).click();
  await expect(page.getByLabel('Collector', { exact: true })).toHaveValue('Team 02 collector · 9800000002');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 assigned to Team 02 collector.' })).toBeVisible();

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('What was done').fill('Cleared by Team 02.');
  await page.getByRole('button', { name: 'Close report' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 closed.' })).toBeVisible();
  // Closed reports leave the default "Open" view, and the history shows every step.
  await expect(page.getByRole('button', { name: 'Select R-0001' })).toHaveCount(0);
  await page.getByLabel('Filter by status').selectOption('Closed');
  await page.getByRole('button', { name: 'Select R-0001' }).click();
  await expect(page.getByRole('list', { name: 'History' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByText('Resolved: Cleared by Team 02.', { exact: false })).toBeVisible();
  await page.getByRole('searchbox').fill('no matching report');
  await expect(page.getByText('No matching records.', { exact: false })).toBeVisible();
});

test('schedule creation, editing, date filtering and CSV download', async ({ page }) => {
  await page.goto('/collections');
  await page.getByRole('button', { name: '+ Add schedule', exact: true }).click();
  await page.getByLabel('Service area', { exact: true }).selectOption('Ward C');
  await page.getByLabel('Collection date', { exact: true }).last().fill('2026-12-02');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Select S-004' })).toBeVisible();
  await page.getByRole('button', { name: 'Edit selected' }).click();
  await page.getByLabel('Status', { exact: true }).selectOption('Completed');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('cell', { name: 'Completed', exact: true })).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toBe('collections-demo.csv');
});

test('route selection and vehicle assignment', async ({ page }) => {
  await page.goto('/routes');
  await page.getByRole('button', { name: 'Select B-01' }).click();
  await expect(page.getByText('Route B-01 · Ward B')).toBeVisible();
  await page.getByRole('button', { name: 'Assign vehicle' }).click();
  await page.getByLabel('Vehicle', { exact: true }).selectOption('V-04');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Vehicle V-04 · Team 03')).toBeVisible();
  await page.getByRole('button', { name: 'Optimize route', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Optimized (demo)', exact: true })).toBeDisabled();
});

test('live tracking lists the sharing vehicle and explains dropped GPS readings', async ({ page }) => {
  await page.goto('/routes');
  const panel = page.locator('.tracking-panel');
  await expect(panel.getByRole('heading', { name: 'Live vehicle tracking' })).toBeVisible();
  await expect(panel.getByRole('table', { name: 'Vehicles sharing location' })).toContainText('Team 02 collector');
  await expect(panel).toContainText('8 readings');
  await expect(panel).toContainText('6 kept');
  await expect(panel).toContainText('Impossible jump (> 90 km/h) 1');
  await expect(panel).toContainText('Poor accuracy (> 30 m) 1');
  const map = panel.getByRole('img', { name: /GPS track of Team 02 collector: 6 readings kept, 2 dropped/ });
  await expect(map.locator('.track-dropped')).toHaveCount(2);
  await panel.getByLabel('Show raw readings').uncheck();
  await expect(map.locator('.track-dropped')).toHaveCount(0);
  await expect(map.locator('.track-kept')).toHaveCount(1);
  await expect(map.locator('.track-now')).toBeVisible();
});

test('staff invitation, permissions and settings persist', async ({ page }) => {
  await page.goto('/users');
  await expect(page.getByRole('cell', { name: 'Resident 01', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '+ Add staff account', exact: true }).click();
  await page.getByLabel('Name / team').fill('Team 04');
  await page.getByLabel('Email').fill('team04@safairoute.local');
  await page.getByRole('button', { name: 'Create invitation' }).click();
  await expect(page.getByRole('textbox', { name: 'Invitation link' })).toHaveValue(/\/invite\//);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('cell', { name: 'Team 04', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Invited', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Select Resident 01' }).click();
  await page.getByRole('button', { name: 'Edit permissions' }).click();
  await page.getByLabel('Account status').selectOption('Suspended');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('cell', { name: 'Suspended' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Pickup reminders', { exact: true }).selectOption('false');
  await page.getByRole('button', { name: 'Save configuration' }).click();
  await page.reload();
  await expect(page.getByLabel('Pickup reminders', { exact: true })).toHaveValue('false');
  await page.getByRole('button', { name: 'Manage service areas' }).click();
  await page.getByLabel('Service areas (comma separated)').fill('Ward A, Ward B, Ward D');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Service areas · Ward A, Ward B, Ward D (sample)')).toBeVisible();
});

test('zones load from the API, draw on the map, and can be added and edited', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('img', { name: /Zone map: A1 in Ward A, B1 in Ward B; 1 collection locations/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: '61.6 ha' }).first()).toBeVisible();
  await page.getByRole('button', { name: '+ Add zone' }).click();
  await page.getByLabel('Zone code').fill('a2');
  await page.getByLabel('Zone name').fill('Zone A2');
  await page.getByLabel('Boundary corners').fill('27.665, 85.330\n27.672, 85.330');
  await page.getByRole('button', { name: 'Create zone' }).click();
  await expect(page.getByText('A boundary needs at least 3 corners.')).toBeVisible();
  await page.getByLabel('Boundary corners').fill('27.665, 85.330\n27.672, 85.330\n27.672, 85.338\n27.665, 85.338');
  await page.getByRole('button', { name: 'Create zone' }).click();
  await expect(page.getByRole('button', { name: 'Select zone A2' })).toBeVisible();
  await expect(page.getByRole('img', { name: /A2 in Ward A/ })).toBeVisible();
  await page.getByRole('button', { name: 'Select zone B1' }).click();
  await page.getByRole('button', { name: 'Edit zone' }).click();
  await expect(page.getByLabel('Boundary corners')).toHaveValue('27.672, 85.338\n27.679, 85.338\n27.679, 85.346\n27.672, 85.346');
  await page.getByLabel('Status').selectOption('Inactive');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Zone B1 updated.')).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Inactive' })).toBeVisible();
});

test('keyboard dialog traps focus, cancels and returns focus', async ({ page }) => {
  await page.goto('/users');
  const trigger = page.getByRole('button', { name: '+ Add staff account', exact: true });
  await trigger.click();
  await expect(page.getByLabel('Name / team')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Create invitation' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test(`responsive navigation and no page overflow at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    for (const name of ['Overview', 'Reports', 'Collections', 'Routes', 'Users', 'Analytics', 'Settings']) {
      if (viewport.width < 700) await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/screenshots/${name}-${viewport.width}.png`, fullPage: true });
    }
  });
}
