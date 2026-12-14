import { test, expect } from '@playwright/test';
import { mockApi } from './mockApi';

test.beforeEach(async ({ page }) => { await mockApi(page); });

test('all seven pages render with local SVGs and no browser errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  for (const name of ['Overview', 'Reports', 'Collections', 'Routes', 'Users', 'Analytics', 'Settings']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.locator('img').evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    await page.evaluate(() => document.fonts.ready);
    const assets = await page.locator('img:not(.google-map img)').evaluateAll(imgs => imgs.map(img => ({ src: new URL(img.src).pathname, width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight })));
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

test('pages without a backend module show no sample data', async ({ page }) => {
  for (const path of ['/collections', '/analytics']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Not built yet' })).toBeVisible();
    await expect(page.getByRole('table')).toHaveCount(0);
  }
  await page.goto('/routes');
  await expect(page.getByRole('heading', { name: 'Not built yet' })).toHaveCount(0);
  await expect(page.getByText('No routes yet. Generate one above.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Live vehicle tracking' })).toBeVisible();
  // Sample records saved by earlier builds are cleared.
  await page.evaluate(() => localStorage.setItem('smartwaste-demo-v1', '{}'));
  await page.goto('/');
  await expect(page.getByRole('link', { name: /^Reports · / })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('smartwaste-demo-v1'))).toBeNull();
});

test('routes: plan from waiting demand, publish, re-plan after a delay, reorder and cancel', async ({ page }) => {
  await page.goto('/routes');
  await expect(page.getByText('1 verified request waiting and 1 household, grouped into 1 collection point.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Waiting demand: 2 points in 1 collection points.' })).toBeVisible();
  await expect(page.getByLabel('Vehicle', { exact: true })).toContainText('BA 1 KHA 1234 · 1500 kg · Team 02 collector');
  await page.getByRole('button', { name: 'Generate route' }).click();
  await expect(page.locator('.toast')).toContainText('RT-0001 proposed: 2 stops');
  const detail = page.locator('.route-detail');
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Proposed (not sent)' })).toBeVisible();
  await expect(detail.getByRole('list', { name: 'Stops of RT-0001' }).getByRole('listitem')).toHaveCount(2);
  await expect(detail).toContainText('estimated distances (no road-routing service configured)');
  await expect(detail.getByRole('region', { name: /Map of RT-0001: 2 stops/ })).toBeVisible();

  await detail.getByRole('button', { name: 'Publish to driver' }).click();
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Sent to driver' })).toBeVisible();
  await expect(page.getByText('0 verified requests waiting and 0 households')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Vehicles', exact: true })).toContainText('RT-0001 · Sent to driver', { timeout: 20_000 });

  await detail.getByRole('button', { name: 'Delay' }).click();
  const dialog = page.getByRole('dialog', { name: 'Report a delay' });
  await dialog.getByLabel('Held up for (minutes)').fill('25');
  await dialog.getByLabel('What happened').fill('Traffic jam');
  await dialog.getByRole('button', { name: 'Re-plan' }).click();
  await expect(detail).toContainText('Revision 2 · Significant delay');
  await expect(detail).toContainText('Planned from 25 minutes from now because of the reported delay.');
  await expect(detail).toContainText('“Traffic jam”');

  await detail.getByRole('button', { name: 'Edit stop order' }).click();
  await detail.getByRole('button', { name: 'Move Home of Resident 01 earlier' }).click();
  await detail.getByRole('button', { name: 'Save order' }).click();
  await expect(detail.getByRole('listitem').first()).toContainText('Home of Resident 01');
  await expect(detail).toContainText('Revision 3 · Edited by staff');

  await detail.getByRole('button', { name: 'Cancel route' }).click();
  await page.getByRole('dialog', { name: 'Cancel RT-0001?' }).getByRole('button', { name: 'Cancel route' }).click();
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Cancelled' })).toBeVisible();
  await expect(page.getByText('1 verified request waiting and 1 household')).toBeVisible();
});

test('vehicles can be added with a depot and a clear error for duplicates', async ({ page }) => {
  await page.goto('/routes');
  await page.getByRole('button', { name: 'Add vehicle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a vehicle' });
  await dialog.getByLabel('Registration number').fill('ba 2 kha 9999');
  await dialog.getByLabel('Name').fill('Tipper 3');
  await dialog.getByLabel('Capacity (kg)').fill('800');
  await dialog.getByLabel('Depot (latitude, longitude)').fill('27.674, 85.334');
  await dialog.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(page.locator('.toast')).toContainText('BA 2 KHA 9999 added.');
  await expect(page.getByRole('table', { name: 'Vehicles', exact: true })).toContainText('BA 2 KHA 9999');
  await page.getByRole('button', { name: 'Add vehicle' }).click();
  await dialog.getByLabel('Registration number').fill('BA 1 KHA 1234');
  await dialog.getByLabel('Name').fill('Copy');
  await dialog.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(page.locator('.toast')).toContainText('Another vehicle already has this registration number.');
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
  await expect(panel.getByRole('region', { name: /GPS track of Team 02 collector: 6 readings kept, 2 dropped; raw readings shown/ })).toBeVisible();
  await panel.getByLabel('Show raw readings').uncheck();
  await expect(panel.getByRole('region', { name: /GPS track of Team 02 collector: 6 readings kept, 2 dropped; filtered track only/ })).toBeVisible();
  await expect(panel.getByLabel('Track period')).toHaveValue('1');
});

test('staff invitation and permissions', async ({ page }) => {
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
});

test('zones load from the API, draw on the map, and can be added and edited', async ({ page }) => {
  await page.goto('/settings');
  await expect(page.getByRole('region', { name: /Zone map: A1 in Ward A, B1 in Ward B; 1 collection locations/ })).toBeVisible();
  await expect(page.getByRole('region', { name: /Zone map/ }).getByRole('status')).toContainText('Google Maps could not load');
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
  await expect(page.getByRole('region', { name: /A2 in Ward A/ })).toBeVisible();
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
