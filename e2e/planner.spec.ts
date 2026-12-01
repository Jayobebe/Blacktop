import { test, expect, expectHealthy } from './fixtures';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const ROUTE = {
  id: 'r1',
  name: 'Wales weekend',
  from: { lat: 52, lng: -2.5, name: 'Home' },
  via: [{ lat: 52.2, lng: -2.7, name: 'Cafe' }, { lat: 52.4, lng: -3, name: 'Bunkhouse' }],
  to: { lat: 52.6, lng: -3.2, name: 'Barmouth' },
  distanceMeters: 100000,
  durationSeconds: 7200,
  createdAt: new Date().toISOString(),
};

test('a saved route takes a night, a date and what it cost, and its days reach the calendar', async ({ page, context, signedIn, errors }) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 52, longitude: -2.5, accuracy: 10 });
  const asked: Array<Record<string, unknown>> = [];
  await page.route('**/functions/v1/place-search', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const body = JSON.parse(r.request().postData() || '{}');
    asked.push(body);
    const reply = (o: unknown, status = 200) => r.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(o) });
    if (body.kind === 'route') {
      const c = body.coordinates as [number, number][];
      return reply({
        geometry: { type: 'LineString', coordinates: c.flatMap((p, i) => (i ? [[(p[0] + c[i - 1][0]) / 2, (p[1] + c[i - 1][1]) / 2], p] : [p])) },
        distance: 90000,
        duration: 5400,
        ...(body.steps ? { legs: c.slice(1).map(() => ({ distance: 30000, duration: 1800, steps: [] })) } : {}),
      });
    }
    if (body.kind === 'closures')
      return reply({ v: 1, at: Date.now(), credit: 'Test', closures: [{ id: 'x', lines: [[[-2.6, 52.1]]], road: 'A99', from: Date.now() - 1000, to: Date.now() + 40 * 864e5 }] });
    return reply([]);
  });
  await page.route('**/storage/v1/object/public/speed-cells/closures/**', (r) => r.fulfill({ status: 404, headers: CORS, body: '' }));
  await page.addInitScript((route) => {
    if (localStorage.getItem('blacktop_saved_routes')) return;
    localStorage.setItem('blacktop_saved_routes', JSON.stringify([route]));
    localStorage.setItem('blacktop_country', JSON.stringify({ here: 'GB', home: 'GB', lat: 52, lng: -2.5 }));
  }, ROUTE);
  await page.goto('/routes/new');
  // The saved routes are there to open again.
  await page.getByRole('button', { name: /Wales weekend/ }).click();
  await expect(page.getByText('A99 closed')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Go round it' }).click();
  await expect.poll(() => asked.some((b) => b.kind === 'route' && Array.isArray(b.closed) && (b.closed as unknown[]).length === 1)).toBe(true);
  // A night at the second stop: two days.
  await page.getByRole('button', { name: 'Stay the night here' }).nth(1).click();
  await expect(page.getByText('2 days').first()).toBeVisible();
  await page.getByRole('button', { name: 'Days, stays and costs' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Home → Bunkhouse')).toBeVisible();
  await expect(sheet.getByText(/60 km|37 mi/)).toBeVisible();
  await sheet.locator('input[type=date]').fill(today());
  await sheet.getByRole('switch', { name: 'Suggest breaks' }).click();
  for (const who of ['Sam', 'Alex']) {
    await sheet.getByLabel("Who's going").fill(who);
    await sheet.getByRole('button', { name: 'Add', exact: true }).click();
  }
  await sheet.getByLabel('What for').fill('Fuel');
  await sheet.getByLabel('Amount').fill('30');
  await sheet.getByRole('button', { name: 'Add cost' }).click();
  await expect(sheet.getByText(/Alex pays Sam .*15/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save route' }).click();
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_saved_routes')!)[0]);
  expect(kept.via[1].night).toBeTruthy();
  expect(kept.dayTotals).toEqual([[60000, 3600], [30000, 1800]]);
  expect(kept.breaks).toBe(true);
  const plans = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_calendar')!));
  expect(plans.map((p: { title: string }) => p.title)).toEqual(['Wales weekend: day 1', 'Wales weekend: day 2']);
  await page.goto(`/calendar?day=${today()}`);
  await expect(page.getByText('Wales weekend: day 1').first()).toBeVisible();
  await page.getByRole('button', { name: 'See plan' }).first().click();
  await expect(page).toHaveURL(/edit=r1/);
  await expectHealthy(page, errors);
});

test('a photo added to a ride goes where it was taken, and stays out of local storage', async ({ page, signedIn, errors }) => {
  void signedIn;
  const start = Date.now() - 3 * 3600_000;
  await page.addInitScript(
    ([at]) => {
      if (localStorage.getItem('blacktop_rides')) return;
      const gpsPoints = Array.from({ length: 60 }, (_, i) => ({ lat: 52 + i * 0.001, lng: -2, timestamp: at + i * 60_000, speed: 30 }));
      localStorage.setItem('blacktop_rides', JSON.stringify([{ id: 'ride1', name: 'Photo ride', startedAt: new Date(at).toISOString(), endedAt: new Date(at + 3_600_000).toISOString(), duration: 3600, distance: 30, maxSpeed: 60, averageSpeed: 30, gpsPoints, starred: true }]));
    },
    [start],
  );
  await page.goto('/ride/ride1');
  await expect(page.getByText('Photo ride').first()).toBeVisible();
  // A small JPEG drawn in the page, with the browser's own encoder.
  const jpeg = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#c33';
    g.fillRect(0, 0, 64, 64);
    const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/jpeg'));
    return Array.from(new Uint8Array(await b.arrayBuffer()));
  });
  await page.locator('input[type=file][multiple]').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(jpeg) });
  await expect(page.getByRole('button', { name: 'Ride photo' })).toHaveCount(1);
  await page.getByRole('button', { name: 'Ride photo' }).click();
  await page.getByLabel('Where on the ride').fill(String(start + 30 * 60_000));
  await expect(page.getByText(/On the flyover at/)).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).last().click();
  const rides = await page.evaluate(() => localStorage.getItem('blacktop_rides')!);
  expect(rides).not.toContain('data:image');
  expect(JSON.parse(rides)[0].photos[0].at).toBe(start + 30 * 60_000);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Ride photo' }).locator('img')).toBeVisible();
  await expectHealthy(page, errors);
});
