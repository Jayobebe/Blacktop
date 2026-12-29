import { readFileSync } from 'node:fs';
import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

const ME = '00000000-0000-4000-8000-000000000e2e';
const SAM = '00000000-0000-4000-8000-00000000005a';
const JO = '00000000-0000-4000-8000-000000000010';
const CONVOY = '00000000-0000-4000-8000-0000000000c0';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
/** A real road over the Peak District (OpenStreetMap contributors, by way of OSRM), 20 km. */
const ROAD = JSON.parse(readFileSync('e2e/road.json', 'utf8')) as [number, number][];

const M = 111_320;
const cum = [0];
for (let i = 1; i < ROAD.length; i++) cum.push(cum[i - 1] + Math.hypot((ROAD[i][1] - ROAD[i - 1][1]) * M, (ROAD[i][0] - ROAD[i - 1][0]) * M * Math.cos((ROAD[i][1] * Math.PI) / 180)));
const TOTAL = cum[cum.length - 1];
const at = (m: number) => {
  const d = Math.max(0, Math.min(TOTAL, m));
  const i = Math.max(1, cum.findIndex((c) => c >= d));
  const k = (d - cum[i - 1]) / Math.max(0.01, cum[i] - cum[i - 1]);
  return { lat: ROAD[i - 1][1] + (ROAD[i][1] - ROAD[i - 1][1]) * k, lng: ROAD[i - 1][0] + (ROAD[i][0] - ROAD[i - 1][0]) * k };
};

test('riders who agreed are kept for the replay, others and their speeds are not', async ({ page, context, signedIn, errors }) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.74, longitude: -2.95, accuracy: 5 });
  const server = newRealtime();
  await fakeRealtime(page, server);
  await page.addInitScript(
    ([id]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('blacktop_active_convoy_id', id);
      const settings = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...settings, convoyReplay: true, flyoverEnabled: true }));
      localStorage.setItem('blacktop_active_ride', JSON.stringify({
        isActive: true, startedAt: new Date(Date.now() - 120_000).toISOString(), isConvoyMode: true, isPaused: false, currentSpeed: 0, maxSpeed: 41, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
        distance: 7.5, duration: 120, gpsPoints: [{ lat: 53.7399, lng: -2.95, speed: 20, timestamp: Date.now() - 1000 }, { lat: 53.74, lng: -2.95, speed: 20, timestamp: Date.now() }], gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
      }));
    },
    [CONVOY] as const,
  );
  const convoy = { id: CONVOY, code: 'ABC123', name: 'E2E', leader_id: SAM, destination_name: null, destination_address: null, destination_lat: null, destination_lng: null, is_active: true, is_paused: false, ride_ended_at: null, ride_started_at: '2026-12-01T10:00:00Z' };
  const member = (user_id: string, name: string) => ({ id: user_id, user_id, convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', has_navigated: false, accent_color: 'emerald', profiles: { display_name: name } });
  await page.route('**/rest/v1/convoys**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify((r.request().headers()['accept'] || '').includes('vnd.pgrst.object') ? convoy : [convoy]) }));
  await page.route('**/rest/v1/convoy_members**', (r) =>
    r.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify(decodeURIComponent(r.request().url()).includes('convoys!inner') ? [{ convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', convoys: convoy }] : [member(ME, 'E2E Rider'), member(SAM, 'Sam'), member(JO, 'Jo')]),
    }),
  );
  await page.goto('/ride');
  await expect(page.locator('[data-tip="end-ride"]:visible').first()).toBeVisible({ timeout: 30_000 });
  const topic = `convoy-live:${CONVOY}`;
  // This phone says it may be kept too.
  await expect.poll(() => server.heard.some((h) => h.includes(topic) && h.includes(ME) && h.includes('"k":1')), { timeout: 20_000 }).toBe(true);
  for (let i = 0; i < 16; i++) {
    const p = { s: 47, t: 88, d: 8, w: 0, lng: -2.95, h: 0 };
    server.say(topic, 'stats', { ...p, u: SAM, lat: 53.7401 + i * 0.0001, k: 1 });
    server.say(topic, 'stats', { ...p, u: JO, lat: 53.7399 - i * 0.0001 });
    await page.waitForTimeout(120);
  }
  const convoyOver = () => page.evaluate(() => (JSON.parse(localStorage.getItem('blacktop_rides') || '[]') as Array<{ id: string; convoyWith?: string[] }>)[0]);
  const end = page.locator('[data-tip="end-ride"]:visible').first();
  await end.click();
  await end.click().catch(() => {});
  await expect.poll(convoyOver, { timeout: 20_000 }).toBeTruthy();
  const ride = await convoyOver();
  expect(ride.convoyWith).toEqual(['Sam']);
  const rows = await page.evaluate(
    () =>
      new Promise<Array<{ id: string; riders: Array<Record<string, string>> }>>((done, no) => {
        const open = indexedDB.open('blacktop_convoy_tracks');
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const all = open.result.transaction('rides').objectStore('rides').getAll();
          all.onsuccess = () => done(all.result);
        };
      }),
  );
  // Sam's line with the ride, nothing of the ride in progress left, and nothing but where they were.
  expect(rows.map((r) => r.id)).toEqual([ride.id]);
  expect(rows[0].riders.map((r) => r.name)).toEqual(['Sam']);
  expect(Object.keys(rows[0].riders[0]).sort()).toEqual(['color', 'id', 'name', 't']);
  await expectHealthy(page, errors);
});

/** A saved convoy ride along the road, Sam and Jo with it, as the phone stores them. */
async function seedRide(page: import('@playwright/test').Page) {
  const V = 18;
  const start = Date.now() - 3 * 3600_000;
  const secs = Math.floor(TOTAL / V);
  const gpsPoints = Array.from({ length: secs }, (_, s) => ({ ...at(s * V), timestamp: start + s * 1000, speed: 40 }));
  const line = (ahead: (s: number) => number) => Array.from({ length: Math.floor(secs / 4) }, (_, i) => ({ ...at(400 + i * 4 * V + ahead(i * 4)), t: start + i * 4000 + 400_000 / V }));
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const pack = (pts: Array<{ lat: number; lng: number; t: number }>) => {
    let out = '';
    const put = (n: number) => {
      let v = n < 0 ? -n * 2 - 1 : n * 2;
      while (v >= 32) {
        out += LETTERS[32 + (v % 32)];
        v = Math.floor(v / 32);
      }
      out += LETTERS[v];
    };
    let was = [0, 0, 0];
    for (const p of pts) {
      const now = [Math.round(p.t / 100), Math.round(p.lat * 1e5), Math.round(p.lng * 1e5)];
      now.forEach((n, i) => put(n - was[i]));
      was = now;
    }
    return out;
  };
  const riders = [
    { id: SAM, name: 'Sam', color: '142 71% 45%', t: pack(line((s) => (s < 250 ? -70 : 80))) },
    { id: JO, name: 'Jo', color: '217 91% 60%', t: pack(line((s) => (s < 500 ? -150 : s < 640 ? -150 - (s - 500) * 10 : s < 800 ? -1550 + (s - 640) * 8.75 : -150))) },
  ];
  await page.addInitScript(
    ([points, from]) => {
      if (localStorage.getItem('blacktop_rides')) return;
      const settings = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...settings, flyoverEnabled: true, convoyReplay: true }));
      localStorage.setItem('blacktop_rides', JSON.stringify([{ id: 'ride1', name: 'Snake Pass with the crew', startedAt: new Date(from).toISOString(), endedAt: new Date(from + points.length * 1000).toISOString(), isConvoyRide: true, convoyWith: ['Sam', 'Jo'], duration: points.length, distance: 12.5, maxSpeed: 60, averageSpeed: 40, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints: points, roadChecked: true, places: [{ at: 0, name: 'Castleton' }], starred: true }]));
    },
    [gpsPoints, start] as const,
  );
  await page.goto('/');
  await page.evaluate(
    (riders) =>
      new Promise<void>((done, no) => {
        const open = indexedDB.open('blacktop_convoy_tracks', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('rides', { keyPath: 'id' });
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('rides', 'readwrite');
          tx.objectStore('rides').put({ id: 'ride1', riders });
          tx.oncomplete = () => {
            open.result.close();
            done();
          };
        };
      }),
    riders,
  );
}

test('the flyover plays with the whole convoy in it', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  test.setTimeout(150_000);
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org|elevation-tiles/, (r) => r.continue());
  // The flyover needs a map style to start; a bare one, with no tiles to wait for.
  else await page.route(/tiles\.openfreemap\.org/, (r) => (r.request().url().includes('/styles/') ? r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#111' } }] }) }) : r.abort()));
  await seedRide(page);
  await page.goto('/ride/ride1');
  await page.getByRole('button', { name: /With Sam, Jo/ }).click();
  const whole = page.getByRole('button', { name: 'Whole convoy in view' });
  await expect(whole).toBeVisible({ timeout: 30_000 });
  const scrub = page.getByRole('slider', { name: 'Replay position' });
  await expect(scrub).toBeEnabled({ timeout: 60_000 });
  const canvas = page.locator('canvas.touch-none');
  const picture = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg', 0.9));
  const max = Number(await scrub.getAttribute('max'));
  const go = async (share: number, name: string) => {
    await scrub.fill(String(Math.round(max * share)));
    await page.waitForTimeout(process.env.SHOTS ? 5000 : 400);
    const url = await picture();
    if (process.env.SHOTS) (await import('node:fs')).writeFileSync(info.outputPath(`${name}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    return url;
  };
  await go(0.12, 'together');
  await go(0.245, 'front');
  await go(0.53, 'split');
  const all = await go(0.6, 'all');
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('screen.png'), fullPage: false });
  // The camera on this rider alone is another picture.
  await whole.click();
  await expect(whole).toHaveAttribute('aria-pressed', 'false');
  await page.waitForTimeout(400);
  expect(await picture()).not.toBe(all);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1500);
  await expectHealthy(page, errors);
});

test('a ride becomes a route on the roads it took, without its ends', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  await seedRide(page);
  let asked = 0;
  await page.route('**/functions/v1/place-search', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const body = JSON.parse(r.request().postData() || '{}');
    const reply = (o: unknown) => r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(o) });
    if (body.kind !== 'route') return reply([]);
    asked++;
    // A router that goes straight between what it's given, unless they're close: then it takes the road.
    const nearest = (p: [number, number]) => ROAD.reduce((b, q, i) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(ROAD[b][0] - p[0], ROAD[b][1] - p[1]) ? i : b), 0);
    const c = body.coordinates as [number, number][];
    const line = c.flatMap((p, i) => {
      if (!i) return [p];
      const [a, b] = [nearest(c[i - 1]), nearest(p)];
      return cum[b] - cum[a] < 3000 ? [...ROAD.slice(a + 1, b + 1), p] : [p];
    });
    return reply({ geometry: { type: 'LineString', coordinates: line }, distance: 18000, duration: 1200 });
  });
  await page.goto('/ride/ride1');
  await page.getByRole('button', { name: /(Ride|Drive) it again/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch', { name: 'Leave out both ends' })).toBeChecked();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('again.png') });
  await dialog.getByRole('button', { name: 'Save the route' }).click();
  await expect(page).toHaveURL(/routes\/new\?edit=/, { timeout: 20_000 });
  const [route] = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_saved_routes')!));
  const far = (p: { lat: number; lng: number }, q: { lat: number; lng: number }) => Math.hypot((p.lat - q.lat) * M, (p.lng - q.lng) * M * 0.6);
  expect(route.name).toBe('Snake Pass with the crew');
  expect(far(route.from, at(800))).toBeLessThan(60);
  expect(far(route.to, at(0))).toBeGreaterThan(800);
  // More than one go at it, and the points it rides through are few enough for a plan to hold.
  expect(asked).toBeGreaterThan(1);
  expect(route.to.shape.length).toBeGreaterThan(5);
  expect(route.to.shape.length).toBeLessThanOrEqual(21);
  await expectHealthy(page, errors);
});
