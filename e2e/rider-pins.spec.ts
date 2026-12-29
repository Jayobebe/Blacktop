import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

const ME = '00000000-0000-4000-8000-000000000e2e';
const SAM = '00000000-0000-4000-8000-00000000005a';
const JO = '00000000-0000-4000-8000-000000000010';
const CONVOY = '00000000-0000-4000-8000-0000000000c0';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

/** The convoy on the ride's maps: a pin in each rider's colour with their name beside it, none over another. */
test('convoy riders are named pins on the mini map and the big map', async ({ page, context, signedIn, errors }, info) => {
  test.setTimeout(120_000); // GitHub's machines draw the map slowly
  void signedIn;
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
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
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...settings, gForceEnabled: false }));
      localStorage.setItem('blacktop_active_ride', JSON.stringify({
        isActive: true, startedAt: new Date(Date.now() - 120_000).toISOString(), isConvoyMode: true, isPaused: false, currentSpeed: 0, maxSpeed: 41, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
        distance: 7.5, duration: 120, gpsPoints: [{ lat: 53.7399, lng: -2.95, speed: 20, timestamp: Date.now() - 1000 }, { lat: 53.74, lng: -2.95, speed: 20, timestamp: Date.now() }], gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
      }));
    },
    [CONVOY] as const,
  );
  const convoy = { id: CONVOY, code: 'ABC123', name: 'E2E', leader_id: SAM, destination_name: null, destination_address: null, destination_lat: null, destination_lng: null, is_active: true, is_paused: false, ride_ended_at: null, ride_started_at: '2026-12-01T10:00:00Z' };
  const member = (user_id: string, name: string) => ({ id: user_id, user_id, convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', has_navigated: false, accent_color: user_id === SAM ? 'green' : 'pink', profiles: { display_name: name } });
  await page.route('**/rest/v1/convoys**', (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify((r.request().headers()['accept'] || '').includes('vnd.pgrst.object') ? convoy : [convoy]) }));
  await page.route('**/rest/v1/convoy_members**', (r) =>
    r.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify(decodeURIComponent(r.request().url()).includes('convoys!inner') ? [{ convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', convoys: convoy }] : [member(ME, 'E2E Rider'), member(SAM, 'Sam'), member(JO, 'Jo')]),
    }),
  );
  await page.goto('/ride');
  await expect(page.locator('[data-tip="end-ride"]:visible').first()).toBeVisible({ timeout: 30_000 });
  let n = 0;
  const say = () => {
    void context.setGeolocation({ latitude: 53.74 + (++n % 2) * 1e-7, longitude: -2.95, accuracy: 5 });
    const p = { s: 0, t: 40, d: 8, w: 0, h: 0 };
    server.say(`convoy-live:${CONVOY}`, 'stats', { ...p, u: SAM, lat: 53.74035, lng: -2.95 });
    server.say(`convoy-live:${CONVOY}`, 'stats', { ...p, u: JO, lat: 53.74048, lng: -2.95005 });
    server.present!(`map-presence:${CONVOY}`, [ME, SAM, JO]);
  };
  await expect.poll(() => { say(); return page.locator('.rider-pin-small .rider-pin-dot:visible').count(); }, { timeout: 20_000 }).toBe(2);
  /** Name tags: on screen, in full, clear of each other and of every pin. */
  const clear = (small: boolean) =>
    page.evaluate((small) => {
      const pins = [...document.querySelectorAll<HTMLElement>('.rider-pin')].filter((p) => p.classList.contains('rider-pin-small') === small && p.checkVisibility());
      const tags = pins.map((p) => p.querySelector('.rider-pin-tag')!.getBoundingClientRect());
      const dots = pins.map((p) => p.querySelector('.rider-pin-dot')!.getBoundingClientRect());
      const own = small ? [] : [document.querySelector('.blacktop-user-marker')!.getBoundingClientRect()];
      const meet = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return { names: pins.map((p) => p.textContent).sort(), clash: tags.some((t, i) => tags.some((o, j) => j > i && meet(t, o)) || [...dots, ...own].some((d) => meet(t, d))) };
    }, small);
  await page.waitForTimeout(1500);
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('ride.png') });
  expect(await clear(true)).toEqual({ names: ['Jo', 'Sam'], clash: false });
  await page.locator('button:visible', { has: page.locator('svg.lucide-map') }).last().click();
  await expect.poll(() => { say(); return page.locator('.blacktop-user-marker').count(); }, { timeout: 20_000 }).toBe(1);
  await expect.poll(() => { say(); return page.locator('.rider-pin:not(.rider-pin-small)').count(); }, { timeout: 20_000 }).toBe(2);
  await page.waitForTimeout(4000);
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('map.png') });
  expect(await clear(false)).toEqual({ names: ['Jo', 'Sam'], clash: false });
  await expectHealthy(page, errors);
});
