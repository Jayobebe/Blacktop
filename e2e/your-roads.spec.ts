import { PbfWriter } from 'pbf';
import type { Page } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';
import { LAT0, LNG0, M_LAT, M_LNG, road } from './made-road';

/** Your roads: two rides over one bendy road and one over a straight one, and another bendy road near by nobody has ridden. */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
type Line = [number, number][];
const wiggle = Array.from({ length: 14 }, (_, i) => ({ radius: 70, turn: i % 2 ? 80 : -80 }));
const moved = (line: Line, east: number, north: number): Line => line.map(([x, y]) => [x + east / M_LNG, y + north / M_LAT]);
const BENDY = road(wiggle).coordinates as Line;
const STRAIGHT = moved(road([{ straight: 3000 }]).coordinates as Line, 3000, 0);
const UNRIDDEN = moved(road([...wiggle, ...wiggle]).coordinates as Line, -6000, 0);
const ROADS = [{ line: BENDY, name: 'Ridden Pass' }, { line: STRAIGHT, name: 'Long Street' }, { line: UNRIDDEN, name: 'Fresh Pass' }];

/** A map tile with those roads on it, as OpenFreeMap serves them. */
function tile(z: number, x: number, y: number) {
  const n = 2 ** z;
  const px = ([lng, lat]: [number, number]) => {
    const r = (lat * Math.PI) / 180;
    return [Math.round((((lng + 180) / 360) * n - x) * 4096), Math.round((((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n - y) * 4096)];
  };
  const zig = (v: number) => (v << 1) ^ (v >> 31);
  const layer = (name: string, key: string, values: string[]) => (_: unknown, pbf: PbfWriter) => {
    pbf.writeVarintField(15, 2);
    pbf.writeStringField(1, name);
    ROADS.forEach(({ line }, i) => {
      const pts = line.map(px);
      const geometry: number[] = [];
      let [cx, cy] = [0, 0];
      pts.forEach(([a, b], k) => {
        if (k === 0) geometry.push(9);
        if (k === 1) geometry.push(((pts.length - 1) << 3) | 2);
        geometry.push(zig(a - cx), zig(b - cy));
        [cx, cy] = [a, b];
      });
      pbf.writeMessage(2, (_f: unknown, p: PbfWriter) => {
        p.writePackedVarint(2, [0, i]);
        p.writeVarintField(3, 2);
        p.writePackedVarint(4, geometry);
      }, null);
    });
    pbf.writeStringField(3, key);
    values.forEach((v) => pbf.writeMessage(4, (_v: unknown, p: PbfWriter) => p.writeStringField(1, v), null));
    pbf.writeVarintField(5, 4096);
  };
  const pbf = new PbfWriter();
  pbf.writeMessage(3, layer('transportation', 'class', ROADS.map(() => 'secondary')), null);
  pbf.writeMessage(3, layer('transportation_name', 'name', ROADS.map((r) => r.name)), null);
  return Buffer.from(pbf.finish());
}

async function tiles(page: Page) {
  await page.route('https://tiles.openfreemap.org/planet', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ tiles: ['https://tiles.openfreemap.org/planet/test/{z}/{x}/{y}.pbf'] }) }));
  await page.route(/openfreemap\.org\/planet\/test\/\d+\/\d+\/\d+\.pbf/, (r) => {
    const [z, x, y] = r.request().url().match(/(\d+)\/(\d+)\/(\d+)\.pbf/)!.slice(1).map(Number);
    return r.fulfill({ status: 200, contentType: 'application/x-protobuf', headers: CORS, body: tile(z, x, y) });
  });
}
const ride = (id: string, daysAgo: number, line: Line) => {
  const start = Date.now() - daysAgo * 864e5;
  return { id, startedAt: new Date(start).toISOString(), endedAt: new Date(start + line.length * 1000).toISOString(), isConvoyRide: false, distance: 1, duration: line.length, averageSpeed: 30, maxSpeed: 40, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints: line.map(([lng, lat], i) => ({ lat, lng, speed: 30, timestamp: start + i * 1000 })) };
};

test('your roads: each once, the bendy one best, and a new one near by to plan a route on', async ({ page, signedIn, errors }) => {
  void signedIn;
  await tiles(page);
  await page.addInitScript(
    ([rides, lat, lng]) => {
      localStorage.setItem('blacktop_rides', JSON.stringify(rides));
      localStorage.setItem('blacktop_map_last_view', JSON.stringify({ lat, lng, zoom: 12 }));
    },
    [[ride('b2', 1, [...BENDY].reverse()), ride('b1', 2, BENDY), ride('s', 3, STRAIGHT)], LAT0, LNG0] as const,
  );
  await page.goto('/history');
  await page.getByRole('button', { name: 'Your roads' }).click();
  // 1.4 km of bends once, however often, and 3 km of straight.
  await expect(page.getByText(/^(3 mi|4 km) of different road$/)).toBeVisible({ timeout: 20_000 });
  // The great roads within reach with a card to earn have a block of their own above these.
  const rows = page.locator('li:not([data-road-cards])').and(page.getByRole('listitem'));
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Ridden Pass');
  await expect(rows.first()).toContainText('Ridden 2 times');
  // Near by: the one not ridden, and only that.
  await page.getByRole('tab', { name: 'New near you' }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Fresh Pass');
  await rows.first().getByRole('button').first().click();
  await page.getByRole('button', { name: 'Plan a route' }).click();
  await expect(page).toHaveURL(/routes\/new/);
  await expect(page.getByPlaceholder('Where to?').last()).toHaveValue('End of Fresh Pass');
  await expectHealthy(page, errors);
});

// SHOTS=1: demo mode over the real map, to look at.
if (process.env.SHOTS)
  for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390], ['small', 320, 568]] as const)
    test(`shots: ${name}`, async ({ page, signedIn }, info) => {
      void signedIn;
      await page.setViewportSize({ width, height });
      await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
      await page.addInitScript(() => {
        const s = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
        localStorage.setItem('blacktop-settings', JSON.stringify(s));
        localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
        localStorage.setItem('blacktop_demo_mode', '1');
      });
      await page.goto('/roads');
      await page.waitForTimeout(9000);
      await page.screenshot({ path: info.outputPath(`roads-best-${name}.png`) });
      await page.getByRole('tab', { name: 'New near you' }).click();
      await page.waitForTimeout(4000);
      await page.getByRole('listitem').first().getByRole('button').first().click();
      await page.waitForTimeout(4000);
      await page.screenshot({ path: info.outputPath(`roads-new-${name}.png`) });
    });
