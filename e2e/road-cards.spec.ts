import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';

/** Road cards: Ditchling Beacon ridden in two halves on two rides earns its card; Cheddar as a passenger doesn't. */
type P = [number, number];
/** A road's line, as the app reads it (lib/trackCodec's numbers: worked out here so the test doesn't lean on the code it tests). */
const M = 111_320;
function lineFrom(id: string): P[] {
  const text = JSON.parse(readFileSync(`public/roads/${id}.json`, 'utf8')).line as string;
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const out: P[] = [];
  let [i, x, y] = [0, 0, 0];
  const next = () => {
    let v = 0;
    for (let k = 1; ; k *= 32) {
      const d = L.indexOf(text[i++]);
      v += (d % 32) * k;
      if (d < 32) return v % 2 ? -(v + 1) / 2 : v / 2;
    }
  };
  while (i < text.length) out.push([(x += next()) / 1e5, (y += next()) / 1e5]);
  return out;
}
const walk = (line: P[]) =>
  line.flatMap((b, i): P[] => {
    if (!i) return [b];
    const a = line[i - 1];
    const n = Math.max(1, Math.round(Math.hypot((b[1] - a[1]) * M, (b[0] - a[0]) * M * Math.cos((a[1] * Math.PI) / 180)) / 20));
    return Array.from({ length: n }, (_, k): P => [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n]);
  });
const ride = (id: string, daysAgo: number, line: P[], more = {}) => {
  const start = Date.now() - daysAgo * 864e5;
  return { id, startedAt: new Date(start).toISOString(), endedAt: new Date(start + line.length * 1000).toISOString(), isConvoyRide: false, distance: 2, duration: line.length, averageSpeed: 30, maxSpeed: 40, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints: line.map(([lng, lat], i) => ({ lat, lng, speed: 30, timestamp: start + i * 1000 })), ...more };
};
/** The vault is on Blacktop World. */
const worldOn = (page: Page) =>
  page.addInitScript(() => localStorage.setItem('blacktop-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}'), blacktopWorldEnabled: true, collectiblesEnabled: true })));
async function seed(page: Page) {
  await worldOn(page);
  const beacon = walk(lineFrom('ditchling'));
  const gorge = walk(lineFrom('cheddar'));
  const rides = [ride('two', 1, beacon.slice(Math.floor(beacon.length * 0.4))), ride('one', 2, beacon.slice(0, Math.floor(beacon.length * 0.6))), ride('with', 3, gorge, { passenger: { name: 'Sam' } })];
  await page.addInitScript((r) => {
    if (!localStorage.getItem('blacktop_rides')) localStorage.setItem('blacktop_rides', JSON.stringify(r));
    localStorage.setItem('blacktop_map_last_view', JSON.stringify({ lat: 50.9, lng: -0.1, zoom: 12 }));
  }, rides);
}

test('a great road ridden over two rides earns its card, shown on Home and kept in the vault', async ({ page, signedIn, errors }, info) => {
  test.setTimeout(100_000);
  void signedIn;
  await seed(page);
  await page.goto('/');
  const won = page.getByRole('dialog', { name: 'Road card earned' });
  await expect(won).toBeVisible({ timeout: 45_000 });
  await expect(won.getByRole('heading', { name: 'Ditchling Beacon' }).first()).toBeVisible();
  if (process.env.SHOTS) {
    await page.waitForTimeout(1600);
    await page.screenshot({ path: info.outputPath('reveal.png') });
  }
  await won.getByRole('button', { name: 'Done' }).click();
  await expect(won).toBeHidden();
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_road_cards') || '{}'));
  expect(Object.keys(kept.roads)).toEqual(['ditchling']);
  expect(kept.roads.ditchling).toMatchObject({ ride: 'two', times: 0, shown: true });
  expect(kept.seen).toHaveLength(3);

  // Not shown twice.
  await page.reload();
  await page.waitForTimeout(6000);
  await expect(won).toBeHidden();

  // On the page of the ride that finished it, and from there its card in the vault.
  await page.goto('/ride/two');
  await page.getByRole('button', { name: /Road card earned/ }).click();
  await expect(page).toHaveURL(/world\?road=ditchling/);
  await expect(page.getByRole('button', { name: 'Open the ride' })).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Plan a route' }).click();
  await expect(page).toHaveURL(/routes\/new/);
  await expect(page.getByPlaceholder('Where to?').last()).toHaveValue('End of Ditchling Beacon');
  await expectHealthy(page, errors);
});

test('a road not ridden yet says how to earn it, and the nearest ones are on Your roads', async ({ page, signedIn, errors }) => {
  void signedIn;
  await worldOn(page);
  await page.addInitScript(() => localStorage.setItem('blacktop_map_last_view', JSON.stringify({ lat: 53.3, lng: -1.95, zoom: 12 })));
  await page.goto('/world?road=stelvio');
  await expect(page.getByText('Ride it to earn it')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/shut in winter/)).toBeVisible();
  // Your roads lists it near by, and opens its card.
  await page.goto('/roads');
  await page.getByRole('tab', { name: 'New near you' }).click();
  await page.getByRole('button', { name: /Cat and Fiddle Road/ }).click();
  await expect(page).toHaveURL(/road=cat-and-fiddle/);
  await expectHealthy(page, errors);
});

test('the map finds road cards: near by with Cards, by name when typed, and one picked is drawn and ridden', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  test.setTimeout(100_000);
  await worldOn(page);
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 53.3, longitude: -1.95 });
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  await page.addInitScript(() => {
    localStorage.setItem('blacktop_map_last_view', JSON.stringify({ lat: 53.3, lng: -1.95, zoom: 12 }));
    localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Open the map|Map/ }).first().click();
  const search = page.getByPlaceholder('Search destination...');
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.click();
  const more = page.getByRole('button', { name: /^Show \d+ more/ }).filter({ visible: true }).first();
  const cards = page.locator('[data-chip="cards"]').filter({ visible: true }).first();
  if (!(await cards.isVisible())) await more.click();
  await cards.click();
  await expect(page.locator('[data-road]').first()).toHaveAttribute('data-road', 'cat-and-fiddle');
  await expect(page.locator('[data-road="snake-pass"]')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('map-cards.png') });

  // By its number, then picked.
  await search.fill('a57');
  await page.locator('[data-road="snake-pass"]').click();
  const card = page.getByRole('region', { name: 'Snake Pass' });
  await expect(card).toBeVisible();
  if (process.env.SHOTS) {
    await page.waitForTimeout(3500);
    await page.screenshot({ path: info.outputPath('map-road.png') });
  }
  await card.getByText('See the card').click();
  const lifted = page.getByRole('dialog', { name: 'Snake Pass' });
  await expect(lifted.getByText('Ride it to earn it')).toBeVisible();
  await lifted.getByRole('button', { name: 'Back' }).click();
  await expect(lifted).toBeHidden();
  await card.getByRole('button', { name: 'Navigate' }).click();
  await expect(page.getByText('Route loaded · Snake Pass')).toBeVisible();
  await expect(card).toBeHidden();
  await expectHealthy(page, errors);
});

if (process.env.SHOTS)
  for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390], ['small', 320, 568]] as const)
    test(`shots: ${name}`, async ({ page, signedIn }, info) => {
      void signedIn;
      test.setTimeout(120_000);
      await worldOn(page);
      await page.setViewportSize({ width, height });
      await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
      await page.addInitScript(() => {
        localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
        localStorage.setItem('blacktop_demo_mode', '1');
      });
      const shot = (n: string) => page.screenshot({ path: info.outputPath(`${n}-${name}.png`) });
      await page.goto('/world?vault=1');
      await page.waitForTimeout(5000);
      await page.getByRole('heading', { name: 'Road cards' }).first().scrollIntoViewIfNeeded();
      await shot('row');
      await page.getByRole('button', { name: /Full vault/ }).first().click();
      await page.waitForTimeout(1500);
      await page.getByRole('heading', { name: 'Road cards' }).last().scrollIntoViewIfNeeded();
      await shot('full');
      for (const id of ['stelvio', 'grossglockner']) {
        await page.goto(`/world?road=${id}`);
        await page.waitForTimeout(3500);
        await shot(id);
      }
      await page.goto('/stats');
      await page.waitForTimeout(2500);
      await page.getByText('Road cards').first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(1500);
      await shot('stats');
      await page.goto('/roads');
      await page.waitForTimeout(4000);
      await page.getByRole('tab', { name: 'New near you' }).click();
      await page.waitForTimeout(3000);
      await shot('near');
    });
