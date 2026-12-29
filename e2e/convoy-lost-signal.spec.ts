import type { Page, BrowserContext } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';

/** A rider in Sam's convoy, mid-ride, on a server whose answers the test decides. */
const ME = '00000000-0000-4000-8000-000000000e2e';
const SAM = '00000000-0000-4000-8000-00000000005a';
const CONVOY = '00000000-0000-4000-8000-0000000000c0';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const member = (user_id: string, name: string) => ({
  id: user_id, user_id, convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', has_navigated: false, accent_color: 'orange', profiles: { display_name: name },
});
const convoy = { id: CONVOY, code: 'ABC123', name: 'E2E', leader_id: SAM, destination_name: null, destination_address: null, destination_lat: null, destination_lng: null, is_active: true, is_paused: false, ride_ended_at: null, ride_started_at: '2026-12-01T10:00:00Z' };

async function inSamsConvoy(page: Page, context: BrowserContext) {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.74, longitude: -2.95, accuracy: 5 });
  await page.addInitScript((id) => {
    if (sessionStorage.getItem('set-up')) return;
    sessionStorage.setItem('set-up', '1');
    localStorage.setItem('blacktop_active_convoy_id', id);
    localStorage.setItem('blacktop_active_ride', JSON.stringify({
      isActive: true, startedAt: new Date(Date.now() - 600_000).toISOString(), isConvoyMode: true, isPaused: false, currentSpeed: 0, maxSpeed: 41, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
      distance: 7.5, duration: 600, gpsPoints: [{ lat: 53.7, lng: -2.95, speed: 40, timestamp: Date.now() - 500_000 }, { lat: 53.74, lng: -2.95, speed: 0, timestamp: Date.now() }], gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
    }));
  }, CONVOY);
  const server = {
    /** Over: its members are gone and only the leader may read it. */
    over: false,
    down: false,
    deaf: false,
    heard: [] as string[],
    say: (_topic: string, _event: string, _payload: object) => {},
  };
  const answer = (rows: object[], one: object | null) => async (r: import('@playwright/test').Route) => {
    if (server.down) return r.abort('internetdisconnected');
    const accept = r.request().headers()['accept'] || '';
    const list = server.over ? [] : r.request().url().includes('convoys%21inner') || r.request().url().includes('convoys!inner') ? [{ convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', convoys: convoy }] : rows;
    if (accept.includes('vnd.pgrst.object')) {
      return server.over
        ? r.fulfill({ status: 406, contentType: 'application/json', headers: CORS, body: JSON.stringify({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'x' }) })
        : r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(one ?? list[0]) });
    }
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(list) });
  };
  await page.route('**/rest/v1/convoys**', answer([convoy], convoy));
  await page.route('**/rest/v1/convoy_members**', answer([member(ME, 'E2E Rider'), member(SAM, 'Sam')], null));
  await page.routeWebSocket(/realtime\/v1\/websocket/, (ws) => {
    server.say = (topic, event, payload) => ws.send(JSON.stringify([null, null, `realtime:${topic}`, 'broadcast', { type: 'broadcast', event, payload }]));
    ws.onMessage((raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (server.deaf && (typeof raw !== 'string' || text.includes('"broadcast"'))) return;
      server.heard.push(text);
      if (typeof raw !== 'string') {
        // Binary broadcast: 1 kind, 4 lengths and more, then join ref, ref, topic. Its ref is what the reply needs.
        const [joinLen, refLen, topicLen] = [raw[1], raw[2], raw[3]];
        const from = text.indexOf('realtime:');
        const head = raw.subarray(from - joinLen - refLen, from + topicLen).toString('utf8');
        ws.send(JSON.stringify([head.slice(0, joinLen), head.slice(joinLen, joinLen + refLen), head.slice(joinLen + refLen), 'phx_reply', { status: 'ok', response: {} }]));
        return;
      }
      const [joinRef, ref, topic, event, payload] = JSON.parse(text) as [string, string, string, string, { config?: { postgres_changes?: object[] } }];
      const response = event === 'phx_join' ? { postgres_changes: (payload.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 })) } : {};
      ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    });
  });
  return server;
}
const riding = (page: Page) => expect(page.locator('[data-tip="end-ride"]:visible').first()).toBeVisible({ timeout: 30_000 });

test("the leader ending the ride ends everyone's, and a made-up end doesn't", async ({ page, context, signedIn, errors }) => {
  void signedIn;
  const server = await inSamsConvoy(page, context);
  await page.goto('/ride');
  await riding(page);
  await expect.poll(() => server.heard.some((h) => h.includes('convoy-live:') && h.includes('phx_join')), { timeout: 20_000 }).toBe(true);
  // Said, but the database says otherwise: the ride goes on.
  server.say(`convoy-live:${CONVOY}`, 'over', {});
  server.say(`convoy-control:${CONVOY}`, 'end-ride', {});
  await page.waitForTimeout(2500);
  await riding(page);
  server.over = true;
  server.say(`convoy-live:${CONVOY}`, 'over', {});
  await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('blacktop_rides') || '[]') as unknown[]).length), { timeout: 20_000 }).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('blacktop_active_convoy_id'))).toBeNull();
  await expectHealthy(page, errors);
});

test('the app reopened with no signal is still in its convoy when the signal comes back', async ({ page, context, signedIn }) => {
  void signedIn;
  const server = await inSamsConvoy(page, context);
  server.down = true;
  await page.goto('/ride');
  await riding(page);
  await page.waitForTimeout(3000);
  expect(await page.evaluate(() => localStorage.getItem('blacktop_active_convoy_id'))).toBe(CONVOY);
  server.down = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => server.heard.some((h) => h.includes('convoy-live:') && h.includes('phx_join')), { timeout: 20_000 }).toBe(true);
});

test('a rescue call with no signal says so, keeps trying, and goes when there is some', async ({ page, context, signedIn }) => {
  test.setTimeout(120_000);
  void signedIn;
  const server = await inSamsConvoy(page, context);
  let pushDown = true;
  await page.route('**/functions/v1/send-push', (r) =>
    pushDown ? r.abort('internetdisconnected') : r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ sent: 2 }) }));
  await page.goto('/ride');
  await riding(page);
  await expect.poll(() => server.heard.some((h) => h.includes(`rescue-${CONVOY}`) && h.includes('phx_join')), { timeout: 20_000 }).toBe(true);
  server.deaf = true;
  const box = (await page.locator('[data-tip="rescue"]:visible').first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1400);
  await page.mouse.up();
  await page.getByRole('button', { name: /send rescue/i }).click();
  await expect(page.getByText("Your rescue call hasn't gone yet").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Rescue request sent')).toHaveCount(0);
  // Signal again.
  server.deaf = false;
  pushDown = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.getByText('Rescue request sent').first()).toBeVisible({ timeout: 40_000 });
  const calls = () => server.heard.filter((h) => h.includes('rescue_request')).length;
  expect(calls()).toBeGreaterThan(0);
  // A phone that comes back into the convoy asks, and is told.
  const before = calls();
  server.say(`rescue-${CONVOY}`, 'rescue_ask', {});
  await expect.poll(calls).toBe(before + 1);
});
