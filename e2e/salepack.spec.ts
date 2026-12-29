import type { Page } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';

/**
 * A sale pack's page: opened by someone with no account, and by a rider who
 * takes it into their Garage as a viewing.
 */
const PIXEL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const PACK = {
  status: 'live',
  views: 7,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  soldAt: null,
  expiresAt: new Date(Date.now() + 80 * 864e5).toISOString(),
  data: {
    v: 1,
    title: 'Street Triple RS',
    makeModel: 'Triumph Street Triple',
    kind: 'motorcycle',
    year: 2019,
    price: { amount: 7450, currency: 'GBP' },
    description: 'Lovely bike, always garaged.',
    photos: [PIXEL],
    unit: 'mi',
    odometerKm: 24000,
    ownedSince: Date.now() - 400 * 864e5,
    keepers: 2,
    loggedKm: 9000,
    loggedRides: 80,
    services: [{ name: 'Engine oil', lastAt: Date.now() - 90 * 864e5, lastKm: 21000, intervalKm: 10000, tone: 'ok' }],
    jobs: [{ title: 'Chain adjusted', at: Date.now() - 30 * 864e5, km: 23000 }],
    official: { country: 'GB', plate: 'BT19 RSX' },
    madeAt: Date.now(),
  },
};

async function servePack(page: Page, reports: string[]) {
  await page.route('**/rest/v1/rpc/sale_pack_public', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(PACK) }),
  );
  await page.route('**/rest/v1/rpc/report_sale_pack', (route) => {
    reports.push(route.request().postData() ?? '');
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: 'true' });
  });
}

test('a buyer with no account reads the pack and reports it', async ({ page, errors }) => {
  const reports: string[] = [];
  await servePack(page, reports);
  await page.goto('/sale/abc123');
  await expect(page.getByRole('heading', { name: 'Street Triple RS' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('BT19 RSX')).toBeVisible();
  await expect(page.getByText('Chain adjusted')).toBeVisible();
  await expect(page.getByText('Seen 7 times')).toBeVisible();
  // No account here: nothing offered to add it to.
  await expect(page.getByRole('button', { name: /add to my viewings/i })).toHaveCount(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/sale-1.png`, fullPage: true });

  await page.getByRole('button', { name: /report this page/i }).click();
  await page.getByRole('radio', { name: /looks like a scam/i }).click();
  await page.getByRole('button', { name: /send report/i }).click();
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toContain('scam');
  await expectHealthy(page, errors);
});

test('a rider takes it into their Garage as a viewing', async ({ page, signedIn, errors }) => {
  void signedIn;
  await servePack(page, []);
  await page.goto('/sale/abc123');
  const add = page.getByRole('button', { name: /add to my viewings/i });
  await expect(add).toBeVisible({ timeout: 30_000 });
  await add.click();
  await expect(page).toHaveURL(/\/garage\?viewing=/, { timeout: 15_000 });
  const viewing = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_viewings') || '[]')[0]);
  expect(viewing.name).toBe('Street Triple RS');
  expect(viewing.sale).toBe('abc123');
  expect(viewing.salePlate).toBe('BT19 RSX');
  expect(viewing.year).toBe('2019');
  expect(viewing.pics.length).toBe(1);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/sale-2.png`, fullPage: true });

  // Back on the page it now opens the same viewing rather than adding another.
  await page.goto('/sale/abc123');
  await expect(page.getByRole('button', { name: /open my viewing notes/i })).toBeVisible({ timeout: 30_000 });
  await expectHealthy(page, errors);
});

test.describe('a seller in demo mode', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('blacktop_demo_mode', '1');
      } catch {
        /* the test will say so */
      }
    });
  });

  test('the listing shows on the Console and the calendar, and prints as a brochure', async ({ page, signedIn, errors }) => {
    // The Console, the calendar and a whole brochure: most of a minute on a busy machine.
    test.setTimeout(100_000);
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    // Blacktop Console: the demo Ducati's page, five days left, so Renew is offered.
    await page.goto('/');
    await page.evaluate(() => window.history.replaceState({ usr: { deck: 'console' }, key: 'e2e', idx: 0 }, ''));
    await page.reload();
    const card = page.locator('section.frost', { hasText: 'Listed for sale' });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(/Seen 143 times\. The page ends in \d days\./)).toBeVisible();
    await expect(card.getByRole('button', { name: 'Renew' })).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/sale-3-console.png`, fullPage: true });

    // The calendar: the day the page ends.
    const end = new Date(Date.now() + 5 * 864e5);
    const day = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
    await page.goto(`/calendar?day=${day}`);
    await expect(page.getByText("V4 Ducati's sale page ends")).toBeVisible({ timeout: 30_000 });
    if (shot) await page.screenshot({ path: `${shot}/sale-4-calendar.png`, fullPage: true });

    // The logbook's sale pack: a brochure to print.
    await page.goto('/garage?logbook=handover&bike=demo-bike-01');
    await page.getByRole('button', { name: /listed · seen 143 times/i }).click({ timeout: 30_000 });
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: /brochure to print/i }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe('v4-ducati-for-sale.pdf');
    const path = await file.path();
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(path!);
    expect(bytes.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(bytes.subarray(-7).toString('latin1')).toContain('%%EOF');
    await expectHealthy(page, errors);
  });
});
