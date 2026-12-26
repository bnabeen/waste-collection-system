import { test, expect } from '@playwright/test';
import { mockApi } from './mockApi';
import { SHOW_PICKUP_SCHEDULE } from '../src/features';

const NAV = ['Home', 'Reports', 'Routes', 'Live trucks', 'Statistics', ...(SHOW_PICKUP_SCHEDULE ? ['Pickup schedule'] : []), 'People', 'Wards & zones'];

test.beforeEach(async ({ page }) => { await mockApi(page); });

test('every page renders with local SVGs and no browser errors', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  for (const name of NAV) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
    await expect(page.locator('.topbar .who')).toHaveCount(0);
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect.poll(() => page.locator('img:not(.google-map img)').evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    await page.evaluate(() => document.fonts.ready);
    const assets = await page.locator('img:not(.google-map img)').evaluateAll(imgs => imgs.map(img => ({ src: new URL(img.src).pathname, width: img.getBoundingClientRect().width, height: img.getBoundingClientRect().height, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight })));
    for (const asset of assets) {
      expect(asset.src).toMatch(/^\/assets\/.+\.svg$/);
      expect(Math.abs(asset.width - asset.naturalWidth), asset.src).toBeLessThan(0.02);
      expect(Math.abs(asset.height - asset.naturalHeight), asset.src).toBeLessThan(0.02);
    }
    await page.screenshot({ path: `test-results/screenshots/${name.toLowerCase().replace(/\W+/g, '-')}-desktop.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('reports load from the API and go through verify, assign and close', async ({ page }) => {
  await page.goto('/reports');
  // No admin identity label in the Reports top bar, and no detail card stacked below the table before clicking.
  await expect(page.locator('.topbar .who')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // Highest priority first: R-0002 leads; clicking it opens its details as a pop-up with the score explained.
  await expect(page.getByRole('row').nth(1)).toContainText('R-0002');
  await page.getByRole('button', { name: 'Select R-0002' }).click();
  const detail = page.getByRole('dialog', { name: /R-0002 · Missed collection/ });
  // Plain summary first; the exact calculation is one click away.
  await expect(detail.getByRole('region', { name: 'Priority' })).toContainText('Medium40 of 100');
  await expect(detail.getByText('No photo was sent with this report.')).toBeVisible();
  await detail.getByText('How the score is worked out').click();
  const breakdown = detail.getByRole('table', { name: 'Priority score breakdown' });
  await expect(breakdown).toContainText('Urgency');
  await expect(breakdown.getByRole('row').last()).toContainText('40.2'); // 0.30·0.6 + 0.20·0.66 + 0.15·0.6
  await page.screenshot({ path: 'test-results/screenshots/reports-popup-desktop.png' });
  await detail.getByRole('button', { name: 'Close window' }).click();
  await expect(detail).toHaveCount(0);
  await page.getByLabel('Filter by ward').selectOption('Ward A');
  await expect(page.getByRole('button', { name: 'Select R-0002' })).toHaveCount(0);
  await page.getByRole('cell', { name: 'Illegal dumping' }).click();
  await expect(page.getByText('Construction waste dumped beside the canal.')).toBeVisible();
  await expect(page.getByText('Resident 01 · 9800000001', { exact: false })).toBeVisible();
  // Assigning comes only after verification.
  await expect(page.getByRole('button', { name: 'Assign collector' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Verify', exact: true }).click();
  await page.getByLabel('Urgency').selectOption('4 · High');
  await page.getByRole('button', { name: 'Verify report' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 verified.' })).toBeVisible();
  // Verification gives a score (urgency 4, medium amount, illegal dumping): 0.30·0.8 + 0.20·0.66 + 0.15·0.9 = 50.7
  await expect(page.getByRole('region', { name: 'Priority' })).toContainText('High51 of 100');
  await page.getByText('How the score is worked out').click();
  await expect(page.getByRole('table', { name: 'Priority score breakdown' }).getByRole('row').last()).toContainText('50.7');

  await page.getByRole('button', { name: 'Assign collector' }).click();
  await expect(page.getByLabel('Collector', { exact: true })).toHaveValue('Team 02 collector · 9800000002');
  await page.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 assigned to Team 02 collector.' })).toBeVisible();

  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByLabel('What was done').fill('Cleared by Team 02.');
  await page.getByRole('button', { name: 'Close report' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'R-0001 closed.' })).toBeVisible();
  await page.getByRole('button', { name: 'Close window' }).click();
  // Closed reports leave the default "Open" view, and the history shows every step.
  await expect(page.getByRole('button', { name: 'Select R-0001' })).toHaveCount(0);
  await page.getByLabel('Filter by status').selectOption('Closed');
  await page.getByRole('button', { name: 'Select R-0001' }).click();
  await page.getByText(/see all 4 steps/).click();
  await expect(page.getByRole('list', { name: 'History' }).getByRole('listitem')).toHaveCount(4);
  await expect(page.getByRole('list', { name: 'History' })).toContainText('Resolved: Cleared by Team 02.');
  await page.getByRole('button', { name: 'Close window' }).click();
  await page.getByRole('searchbox').fill('no matching report');
  await expect(page.getByText('No matching records.', { exact: false })).toBeVisible();
});

test('only built pages are listed and no sample data is shown', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Coming later')).toHaveCount(0);
  await page.goto('/not-a-page');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.goto('/routes');
  await page.getByRole('tab', { name: 'All routes' }).click();
  await expect(page.getByText('No routes yet.', { exact: false })).toBeVisible();
  await page.goto('/live');
  await expect(page.getByRole('heading', { name: 'Trucks sharing location now' })).toBeVisible();
  // Sample records saved by earlier builds are cleared.
  await page.evaluate(() => localStorage.setItem('smartwaste-demo-v1', '{}'));
  await page.goto('/');
  const flow = page.getByRole('region', { name: 'Today’s work, step by step' });
  await expect(flow.getByRole('heading', { name: 'New reports' })).toBeVisible();
  await expect(flow.getByRole('listitem').first()).toContainText('New reports1Needs checking');
  await expect(page.getByRole('link', { name: /Illegal dumping/ })).toHaveAttribute('href', /\/reports\?report=/);
  expect(await page.evaluate(() => localStorage.getItem('smartwaste-demo-v1'))).toBeNull();
});

test('routes: plan from waiting demand, publish, re-plan after a delay, reorder and cancel', async ({ page }) => {
  await page.goto('/routes');
  await expect(page.getByText('1 verified request waiting and 1 household, grouped into 1 collection point.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Waiting demand: 2 points in 1 collection points.' })).toBeVisible();
  await expect(page.getByLabel('Vehicle', { exact: true })).toContainText('BA 1 KHA 1234 · 1500 kg · Team 02 collector');
  await page.getByRole('button', { name: 'Generate route' }).click();
  await expect(page.locator('.toast')).toContainText('RT-0001 planned: 2 stops');
  const detail = page.locator('.route-detail');
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Proposed (not sent)' })).toBeVisible();
  await expect(detail.getByRole('note')).toContainText('Next: send it to a driver.');
  await expect(detail.getByRole('list', { name: 'Where this route is' }).locator('[aria-current="step"]')).toHaveText('1Planned');
  // The proposal waits at the top with a driver choice; the truck's own driver is chosen first.
  const waiting = page.getByRole('list', { name: 'Routes waiting to be sent' });
  await expect(waiting.getByRole('listitem')).toHaveCount(1);
  await expect(waiting.getByLabel('Driver for RT-0001')).toHaveValue('a0000000-0000-4000-8000-000000000002');
  await expect(waiting.getByRole('button', { name: 'Send to Team 02 collector' })).toBeVisible();
  await expect(detail.getByRole('list', { name: 'Stops of RT-0001' }).getByRole('listitem')).toHaveCount(2);
  await expect(detail).toContainText('estimated distances (no road-routing service configured)');
  await expect(detail.getByRole('region', { name: /Map of RT-0001: 2 stops/ })).toBeVisible();

  await detail.getByLabel('Driver for RT-0001').selectOption({ label: 'Team 05 collector · free' });
  await detail.getByRole('button', { name: 'Send to Team 05 collector' }).click();
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Sent to driver' })).toBeVisible();
  await expect(page.locator('.toast')).toContainText('RT-0001 sent to Team 05 collector.');
  await expect(detail).toContainText('driver Team 05 collector');
  await expect(page.getByRole('list', { name: 'Routes waiting to be sent' })).toHaveCount(0);
  await expect(detail.getByRole('group', { name: 'Something went wrong on the road' })).toBeVisible();
  await page.getByRole('tab', { name: 'Plan a route' }).click();
  await expect(page.getByText('0 verified requests waiting and 0 households')).toBeVisible();
  await page.getByRole('link', { name: 'Live trucks', exact: true }).click();
  await page.getByRole('tab', { name: 'All trucks' }).click();
  await expect(page.getByRole('table', { name: 'Vehicles', exact: true })).toContainText('RT-0001 · Sent to driver');
  await page.getByRole('link', { name: 'Routes', exact: true }).click();
  await page.getByRole('tab', { name: /All routes/ }).click();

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
  await expect(detail.getByRole('list', { name: 'Stops of RT-0001' }).getByRole('listitem').first()).toContainText('Home of Resident 01');
  await expect(detail).toContainText('Revision 3 · Edited by staff');

  await detail.getByRole('group', { name: 'Change the plan' }).getByRole('button', { name: 'Cancel route' }).click();
  await page.getByRole('dialog', { name: 'Cancel RT-0001?' }).getByRole('button', { name: 'Cancel route' }).click();
  await expect(detail.getByRole('heading', { name: 'RT-0001 · Cancelled' })).toBeVisible();
  await page.getByRole('tab', { name: 'Plan a route' }).click();
  await expect(page.getByText('1 verified request waiting and 1 household')).toBeVisible();
});

test('vehicles can be added with a depot and a clear error for duplicates', async ({ page }) => {
  await page.goto('/vehicles');
  await expect(page.locator('.topbar .who')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add vehicle' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a vehicle' });
  await dialog.getByLabel('Registration number').fill('ba 2 kha 9999');
  await dialog.getByLabel('Name').fill('Tipper 3');
  await dialog.getByLabel('Capacity (kg)').fill('800');
  // Drivers: every collector of the ward is listed; one who drives another truck is marked as moving.
  await expect(dialog.getByLabel('Driver').locator('option', { hasText: 'moves here from BA 1 KHA 1234' })).toHaveCount(1);
  // The depot is placed by clicking the map, not typed.
  await expect(dialog.getByText('Click the map where the truck parks')).toBeVisible();
  await dialog.locator('.depot-map .google-map-canvas:visible').click({ position: { x: 200, y: 140 } });
  await expect(dialog.getByRole('button', { name: 'Remove depot' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(page.locator('.toast')).toContainText('BA 2 KHA 9999 added.');
  await expect(page.getByRole('table', { name: 'Vehicles', exact: true })).toContainText('BA 2 KHA 9999');
  await page.getByRole('cell', { name: 'BA 2 KHA 9999' }).click();
  const detail = page.getByRole('dialog', { name: 'BA 2 KHA 9999' });
  await expect(detail).toContainText('Tipper 3');
  await expect(detail.getByRole('button', { name: 'Edit vehicle' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/vehicles-popup-desktop.png' });
  await detail.getByRole('button', { name: 'Close window' }).click();
  await expect(detail).toHaveCount(0);
  await page.getByRole('button', { name: 'Add vehicle' }).click();
  await dialog.getByLabel('Registration number').fill('BA 1 KHA 1234');
  await dialog.getByLabel('Name').fill('Copy');
  await dialog.getByLabel('Capacity (kg)').fill('800');
  await dialog.getByRole('button', { name: 'Add vehicle' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Another vehicle already has this registration number.');
});

test('live tracking lists the sharing vehicle and explains dropped GPS readings', async ({ page }) => {
  await page.goto('/live');
  const panel = page.locator('.tracking-panel');
  await expect(panel.getByRole('heading', { name: 'Trucks sharing location now' })).toBeVisible();
  await expect(panel.getByRole('table', { name: 'Vehicles sharing location' })).toContainText('Team 02 collector');
  await expect(panel).toContainText('8 readings');
  await expect(panel).toContainText('6 kept');
  await expect(panel).toContainText('Impossible jump (> 90 km/h) 1');
  await expect(panel).toContainText('Poor accuracy (> 30 m) 1');
  await expect(panel.getByRole('region', { name: /GPS track of Team 02 collector: 6 readings kept, 2 dropped; raw readings shown/ })).toBeVisible();
  await expect(panel).toContainText('Path driven, matched to the roads');
  await panel.getByLabel('Follow the roads').uncheck();
  await expect(panel).toContainText('Path from the kept readings');
  await panel.getByLabel('Show rejected readings').uncheck();
  await expect(panel.getByRole('region', { name: /GPS track of Team 02 collector: 6 readings kept, 2 dropped; filtered track only/ })).toBeVisible();
  await expect(panel.getByLabel('Track period')).toHaveValue('1');
});

test('statistics: main numbers, charts with a table view, filters and export', async ({ page }) => {
  await page.goto('/analytics');
  const tiles = page.locator('.stat-tiles');
  await expect(tiles).toContainText('Stops collected70%7 of 10 stops');
  await expect(tiles).toContainText('Waste collected140.5 kg');
  await expect(tiles).toContainText('Typical time: 26 h');
  // The chart is readable with the keyboard.
  const chart = page.getByRole('group', { name: /^Collection stops per day/ });
  await chart.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.chart-tip')).toContainText('3 Collected');
  await expect(page.locator('.chart-tip')).toContainText('1 Skipped by driver');
  await page.screenshot({ path: 'test-results/screenshots/statistics-tooltip.png' });
  await page.keyboard.press('Escape');
  await page.getByText('Show the numbers behind the charts').click();
  await expect(page.getByRole('table', { name: 'Numbers per day' }).getByRole('row')).toHaveCount(31);
  await expect(page.getByRole('table', { name: 'Truck performance' })).toContainText('2 h 15 min');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export trucks (CSV)' }).click();
  expect((await download).suggestedFilename()).toMatch(/^statistics-trucks-\d{4}-\d\d-\d\d-to-/);
  // 90 days are grouped into weeks.
  await page.getByLabel('Period', { exact: true }).selectOption('Last 90 days');
  await expect(page.getByRole('group', { name: /^Collection stops per week/ })).toBeVisible();
  await page.getByLabel('Ward', { exact: true }).selectOption('Ward B');
  await expect(page.getByText('No finished stops in this period.', { exact: false })).toBeVisible();
  await expect(tiles).toContainText('Stops collected—');
  await page.getByLabel('Period', { exact: true }).selectOption('Choose dates');
  await expect(page.getByLabel('First day')).toBeVisible();
});

test('admin adds a person with a password, sets a new one, and changes permissions', async ({ page }) => {
  await page.goto('/users');
  await expect(page.locator('.topbar .who')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('cell', { name: 'Resident 01', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add person', exact: true }).click();
  await page.getByLabel('Name / team').fill('Team 04');
  await page.getByLabel('Phone').fill('9812345678');
  await page.getByLabel('Starting password').fill('team04-pass');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('.toast')).toContainText('Account created for Team 04. They can sign in now.');
  await expect(page.getByRole('row', { name: /Team 04/ })).toContainText('Active');
  await page.getByRole('cell', { name: 'Team 04', exact: true }).click();
  const created = page.getByRole('dialog', { name: 'Team 04' });
  await created.getByRole('button', { name: 'Set new password' }).click();
  await page.getByLabel('New password', { exact: true }).fill('another-pass');
  await page.getByRole('button', { name: 'Set password' }).click();
  await expect(page.locator('.toast')).toContainText('New password set for Team 04.');
  await created.getByRole('button', { name: 'Close window' }).click();
  await page.getByRole('cell', { name: 'Resident 01', exact: true }).click();
  const detail = page.getByRole('dialog', { name: 'Resident 01' });
  await expect(detail).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/people-popup-desktop.png' });
  await detail.getByRole('button', { name: 'Edit permissions' }).click();
  await page.getByLabel('Account status').selectOption('Suspended');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(detail).toContainText('Suspended');
  await detail.getByRole('button', { name: 'Close window' }).click();
  await expect(page.getByRole('cell', { name: 'Suspended' })).toBeVisible();
});

test('zones load from the API, draw on the map, and can be added and edited', async ({ page }) => {
  await page.goto('/settings'); // old address, now redirects to /areas
  await expect(page).toHaveURL(/\/areas$/);
  await expect(page.getByRole('region', { name: /Zone map: A1 in Ward A, B1 in Ward B; 1 collection locations/ })).toBeVisible();
  const zoneMap = page.getByRole('region', { name: /Zone map/ });
  await expect(zoneMap).toContainText('OpenStreetMap (Google Maps is unavailable right now)');
  await expect(zoneMap.locator('.leaflet-overlay-pane path').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: '61.6 ha' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Add zone', exact: true }).click();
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
  const zoneDialog = page.getByRole('dialog', { name: 'B1 · Zone B1' });
  await expect(zoneDialog).toBeVisible();
  await page.screenshot({ path: 'test-results/screenshots/zones-popup-desktop.png' });
  await zoneDialog.getByRole('button', { name: 'Edit zone' }).click();
  await expect(page.getByLabel('Boundary corners')).toHaveValue('27.672, 85.338\n27.679, 85.338\n27.679, 85.346\n27.672, 85.346');
  await page.getByLabel('Status').selectOption('Inactive');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Zone B1 updated.')).toBeVisible();
  await zoneDialog.getByRole('button', { name: 'Close window' }).click();
  await expect(page.getByRole('cell', { name: 'Inactive' })).toBeVisible();
});

test('notification bell shows unread count and opens the report it is about', async ({ page }) => {
  await page.goto('/');
  const bell = page.getByRole('button', { name: 'Notifications, 1 unread' });
  await expect(bell).toBeVisible();
  await bell.click();
  const panel = page.getByRole('dialog', { name: 'Notifications' });
  await expect(panel.getByRole('button', { name: /R-0001: Illegal dumping/ })).toBeVisible();
  await panel.getByRole('button', { name: /R-0001: Illegal dumping/ }).click();
  // It opens that report's pop-up on the Reports page and counts as read.
  await expect(page).toHaveURL(/\/reports\?report=/);
  await expect(page.getByRole('heading', { name: 'Reports', level: 1 })).toBeVisible();
  const reportDialog = page.getByRole('dialog', { name: /R-0001/ });
  await expect(reportDialog).toBeVisible();
  await reportDialog.getByRole('button', { name: 'Close window' }).click();
  await expect(page.getByRole('button', { name: 'Notifications', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Notifications', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Mark all as read' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
});

test('keyboard dialog traps focus, cancels and returns focus', async ({ page }) => {
  await page.goto('/users');
  const trigger = page.getByRole('button', { name: 'Add person', exact: true });
  await trigger.click();
  await expect(page.getByLabel('Name / team')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Close window' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Create account' })).toBeFocused();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Cancel' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
  test(`responsive navigation and no page overflow at ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    for (const name of NAV) {
      if (viewport.width < 700) await page.getByRole('button', { name: 'Open menu' }).click();
      await page.getByRole('link', { name, exact: true }).click();
      await expect(page.getByRole('heading', { name, exact: true, level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await page.screenshot({ path: `test-results/screenshots/${name.replace(/\W+/g, '-')}-${viewport.width}.png`, fullPage: true });
    }
  });
}

test('pickup schedule: today on Home, add pickup days, cancel and put back a day', async ({ page }) => {
  test.skip(!SHOW_PICKUP_SCHEDULE, 'Pickup schedules are hidden for now (src/features.ts)');
  await page.goto('/');
  const pickups = page.getByRole('region', { name: 'Pickups today and tomorrow' });
  await expect(pickups.getByText(/^Today, .* · 7–9 AM$/)).toBeVisible();
  await expect(pickups.getByText('Zone A1 · Mixed waste').first()).toBeVisible();

  await page.getByRole('link', { name: 'Pickup schedule', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Pickup schedule', level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Add pickup days' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add pickup days' });
  await dialog.getByLabel('Zone').selectOption({ label: 'B1 · Zone B1' });
  await dialog.getByLabel('Mon').uncheck();
  await dialog.getByLabel('Wed').check();
  await dialog.getByLabel('Waste').selectOption({ label: 'Dry waste and recyclables' });
  await dialog.getByRole('button', { name: 'Add pickup days' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Zone B1: Every Wed and Thu' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'Pickup schedules' }).getByText('Dry waste and recyclables')).toBeVisible();

  // Zone A1's pickup today (B1's new days may fall today too).
  const today = page.getByRole('region', { name: /^Today, / }).getByRole('listitem').filter({ hasText: 'Zone A1' });
  await today.getByRole('button', { name: 'Cancel this day' }).click();
  await page.getByRole('dialog').getByLabel('Reason residents will see').fill('Public holiday');
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel this pickup' }).click();
  await expect(today.getByText('Mixed waste · Cancelled: Public holiday')).toBeVisible();
  await today.getByRole('button', { name: 'Put back' }).click();
  await expect(today.getByRole('button', { name: 'Cancel this day' })).toBeVisible();
});
