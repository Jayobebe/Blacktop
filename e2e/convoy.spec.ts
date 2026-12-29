import { test, expect, expectHealthy } from './fixtures';

const ME = '00000000-0000-4000-8000-000000000e2e';
const SAM = '00000000-0000-4000-8000-00000000005a';
const CONVOY = '00000000-0000-4000-8000-0000000000c0';
const LIVE = `realtime:convoy-live:${CONVOY}`;
const member = (user_id: string, name: string) => ({
  id: user_id, user_id, convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', has_navigated: false, accent_color: 'orange', profiles: { display_name: name },
});
const convoy = { id: CONVOY, code: 'ABC123', name: 'E2E', leader_id: SAM, destination_name: null, destination_address: null, destination_lat: null, destination_lng: null, is_active: true, is_paused: false, ride_ended_at: null, ride_started_at: '2026-12-01T10:00:00Z' };
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };

test('convoy positions go over the live channel, both ways, and never to the database', async ({ page, context, signedIn, errors }) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.74, longitude: -2.95, accuracy: 5 });
  await page.addInitScript(
    ([id]) => {
      localStorage.setItem('blacktop_active_convoy_id', id);
      const settings = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...settings, showSpeedRankings: true, speedFocusEnabled: true, speedUnit: 'mph' }));
      localStorage.setItem('blacktop_active_ride', JSON.stringify({
        isActive: true, startedAt: new Date(Date.now() - 60_000).toISOString(), isConvoyMode: true, isPaused: false, currentSpeed: 0, maxSpeed: 41, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
        distance: 7.5, duration: 60, gpsPoints: [{ lat: 53.74, lng: -2.95, speed: 0, timestamp: Date.now() }], gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
      }));
    },
    [CONVOY] as const,
  );
  const writes: string[] = [];
  await page.route('**/rest/v1/convoys**', (r) => {
    const one = (r.request().headers()['accept'] || '').includes('vnd.pgrst.object');
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(one ? convoy : [convoy]) });
  });
  await page.route('**/rest/v1/convoy_members**', (r) => {
    const req = r.request();
    if (req.method() === 'PATCH') writes.push(req.postData() || '');
    const url = decodeURIComponent(req.url());
    const rows = url.includes('convoys!inner') ? [{ convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', convoys: convoy }] : [member(ME, 'E2E Rider'), member(SAM, 'Sam')];
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(req.method() === 'OPTIONS' ? {} : rows) });
  });
  const joins: Array<{ topic: string; config: { private?: boolean } }> = [];
  const sent: string[] = [];
  let say: ((event: string, payload: unknown) => void) | null = null;
  await page.routeWebSocket(/realtime\/v1\/websocket/, (ws) => {
    ws.onMessage((raw) => {
      if (typeof raw !== 'string') {
        sent.push(raw.toString('utf8'));
        return;
      }
      const [joinRef, ref, topic, event, payload] = JSON.parse(raw) as [string, string, string, string, { config?: { private?: boolean; postgres_changes?: object[] } }];
      if (event === 'broadcast') sent.push(raw);
      if (event === 'phx_join') joins.push({ topic, config: payload.config ?? {} });
      const response = event === 'phx_join' ? { postgres_changes: (payload.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 })) } : {};
      ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
      if (topic === LIVE && event === 'phx_join') say = (e, p) => ws.send(JSON.stringify([null, null, LIVE, 'broadcast', { type: 'broadcast', event: e, payload: p }]));
    });
  });
  const mine = () => sent.filter((s) => s.includes('convoy-live:') && s.includes(ME));
  await page.goto('/ride');
  await expect(page.locator('[data-tip="end-ride"]:visible').first()).toBeVisible({ timeout: 30_000 });
  // Joined as a private channel, and asked where everyone is.
  await expect.poll(() => joins.find((j) => j.topic === LIVE)?.config.private, { timeout: 20_000 }).toBe(true);
  await expect.poll(() => sent.some((s) => s.includes('convoy-live:') && s.includes('ask'))).toBe(true);
  // This rider's own figures go out on it.
  await expect.poll(() => mine()[0] ?? '', { timeout: 20_000 }).toContain('"d":7.5');
  // Sam's come in, and somebody who isn't in the convoy is nobody.
  say!('stats', { u: SAM, s: 47, t: null, d: 8, w: 0, lat: 53.741, lng: -2.951 });
  say!('stats', { u: 'nobody', s: 9999, t: 9999, d: 1, w: 0, lat: 999, lng: 0 });
  await page.locator('button:visible', { has: page.locator('svg.lucide-users') }).last().click();
  await expect(page.getByText(/^47\s*mph$/i).first()).toBeAttached({ timeout: 10_000 });
  // Somebody newly arrived asks: answered.
  const before = mine().length;
  say!('ask', {});
  await expect.poll(() => mine().length).toBeGreaterThan(before);
  // All the database hears is that they're still there.
  expect(writes.map((w) => Object.keys(JSON.parse(w)))).toEqual([['last_seen']]);
  await expectHealthy(page, errors);
});

test('a Discord webhook on the server comes home to the phone, once', async ({ page, signedIn, errors }) => {
  void signedIn;
  const asked: string[] = [];
  await page.route('**/rest/v1/discord_integrations**', (r) => {
    const method = r.request().method();
    if (method !== 'OPTIONS') asked.push(method);
    const row = { webhook_url: 'https://discord.com/api/webhooks/123/abc_DEF', server_name: 'Us', role_to_ping: null, auto_announce: true };
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(method === 'GET' ? [row] : []) });
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => localStorage.getItem('blacktop_discord_moved')), { timeout: 30_000 }).toBe('1');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_discord')!).server_name)).toBe('Us');
  expect(asked).toEqual(['GET', 'DELETE']);
  await page.reload();
  await page.waitForTimeout(5000);
  expect(asked.length).toBe(2);
  await expectHealthy(page, errors);
});

for (const [where, lat, lng, code, discord] of [
  ['the UK', 53.74, -2.0, 'GB', true],
  ['Turkey', 39.9, 32.8, 'TR', false],
] as const) {
  test(`Settings in ${where} shows what works there`, async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.addInitScript(([la, ln]) => localStorage.setItem('blacktop_map_last_view', JSON.stringify({ lat: la, lng: ln, zoom: 14 })), [lat, lng] as const);
    await page.goto('/');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_country') || '{}').here), { timeout: 30_000 }).toBe(code);
    await page.goto('/settings');
    const tile = (label: string) => page.locator('section', { has: page.getByText(label, { exact: true }) }).first();
    await expect(tile('Privacy')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Discord', { exact: true }).locator('visible=true')).toHaveCount(discord ? 1 : 0);
    // Either way the last tile ends its row: no gap beside it.
    await expect
      .poll(async () => {
        const box = (await tile('Privacy').boundingBox())!;
        return Math.round(page.viewportSize()!.width - (box.x + box.width));
      })
      .toBeLessThan(30);
    if (process.env.SHOTS) await page.screenshot({ path: test.info().outputPath(`settings-${code}.png`) });
    await expectHealthy(page, errors);
  });
}
