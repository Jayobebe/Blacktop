import { test, expect, expectHealthy } from './fixtures';
import { LAT0, LNG0, M_LAT, M_LNG, road } from './made-road';

/** A tyre's story in the logbook: its miles, corners and track days from the rides since it went on; then in demo mode, and on a sale page. */
const LINE = road([{ straight: 300 }, { radius: 60, turn: -80 }, { straight: 300 }, { radius: 70, turn: 80 }, { straight: 300 }, { radius: 60, turn: -70 }, { straight: 300 }]).coordinates;
void [LAT0, LNG0];
function ridden(id: string, daysAgo: number, track?: object) {
  const start = Date.now() - daysAgo * 864e5;
  let far = 0;
  const gpsPoints = LINE.map((p, i) => {
    if (i) far += Math.hypot((p[0] - LINE[i - 1][0]) * M_LNG, (p[1] - LINE[i - 1][1]) * M_LAT);
    return { lat: p[1], lng: p[0], speed: 35, timestamp: Math.round(start + (far / 15.6) * 1000) };
  });
  return { id, bikeId: 'b1', track, startedAt: new Date(start).toISOString(), endedAt: new Date(start + 600_000).toISOString(), isConvoyRide: false, distance: 40, duration: 600, averageSpeed: 35, maxSpeed: 40, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints };
}
const rides = [ridden('r1', 2), ridden('r2', 9, { trackName: 'Brands Hatch Indy', laps: 12, bestLapMs: 60_000 }), ridden('r3', 40)];
const bike = { id: 'b1', name: 'Test Triple', kind: 'motorcycle', createdAt: Date.now() - 90 * 864e5, photos: {}, baseOdometerKm: 1000, maintenance: [] };

test('a part tells what it has been through, and an older one is given its day', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  await page.addInitScript(
    ([r, b]) => {
      if (localStorage.getItem('blacktop_ledger')) return;
      localStorage.setItem('blacktop_rides', JSON.stringify(r));
      localStorage.setItem('bt.garage.v1', JSON.stringify({ bikes: [b], activeBikeId: 'b1' }));
      localStorage.setItem('blacktop_ledger', JSON.stringify({ currency: 'GBP', vehicles: { b1: { fills: [], costs: [], parts: [{ id: 'p1', kind: 'tyre_rear', name: 'Pirelli Test', fittedAt: Date.now() - 864e5, fittedKm: 1190, lifeKm: 2000 }] } } }));
    },
    [rides, bike] as const,
  );
  await page.goto('/garage?logbook=ledger&bike=b1');
  const next = page.getByRole('button', { name: /next page/i });
  const part = page.getByRole('button', { name: "Rear tyre: what it's been through" });
  for (let i = 0; i < 4 && !(await part.isVisible()); i++) await next.click();
  await part.click();
  const card = page.getByRole('dialog');
  // Fitted yesterday, so far: none of the rides.
  await expect(card.getByText("What it's been through")).toBeVisible();
  await expect(card.getByText('Corners')).toHaveCount(0);

  // It really went on 20 days ago: the odometer then is worked out, and the last two rides are its own.
  await card.getByRole('button', { name: 'Change when it was fitted' }).click();
  const d = new Date(Date.now() - 20 * 864e5);
  await page.locator('input[type="date"]').fill(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  // 1,000 km and the one ride before it, 40 miles: 1,064 km.
  await expect(page.locator('input[inputmode="numeric"]').first()).toHaveValue('661');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(card.getByText('80 mi', { exact: true })).toBeVisible();
  await expect(card.getByText('Left 67%')).toBeVisible();
  await expect(card.getByText('12 laps · Brands Hatch Indy')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('story.png') });
  await expectHealthy(page, errors);
});

test('demo mode tells the demo tyres, and the sale page says what they have done', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  await page.addInitScript(() => localStorage.setItem('blacktop_demo_mode', '1'));
  await page.goto('/garage?logbook=ledger');
  const next = page.getByRole('button', { name: /next page/i });
  const part = page.getByRole('button', { name: "Rear tyre: what it's been through" }).first();
  for (let i = 0; i < 4 && !(await part.isVisible()); i++) await next.click();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('page.png') });
  await part.click();
  await expect(page.getByText('34 laps · Brands Hatch Indy')).toBeVisible();
  await expect(page.getByText('The last one')).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('demo.png') });
  await page.goto('/sale/demo');
  const line = page.getByText(/^Has done .* corners · 1 track day$/).first();
  await expect(line).toBeVisible();
  if (process.env.SHOTS) {
    await line.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('sale.png') });
  }
  await expectHealthy(page, errors);
});
