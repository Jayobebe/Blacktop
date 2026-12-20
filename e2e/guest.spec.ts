import { test, expect, expectHealthy } from './fixtures';

/**
 * Someone new to Blacktop opens a convoy's QR with their phone's own camera: a name, what they're
 * on, the ground rules, and they're in the lobby as a guest, with no profile on the phone. After
 * the ride, the receipt and Done, which leaves nothing behind.
 */
const CONVOY = { id: '11111111-1111-4111-8111-111111111111', code: 'ABC234', leader_id: '22222222-2222-4222-8222-222222222222', name: "Sam's Convoy", destination_name: null, destination_address: null, destination_lat: null, destination_lng: null, is_paused: false, is_listed: false };
const ANON = '00000000-0000-4000-8000-000000000e2e';

test('a newcomer joins a convoy from its link as a guest, with no profile', async ({ page, errors }) => {
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ANON, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 86400 })}.e2e`;
  const user = { id: ANON, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString(), is_anonymous: true };
  const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(body) });
  // The nameless sign-in, the convoy's code, and its member list (the guest under the name given).
  await page.route('**/auth/v1/signup*', (r) => r.fulfill(json({ access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: Math.floor(Date.now() / 1000) + 86400, refresh_token: 'e2e', user })));
  await page.route('**/rest/v1/rpc/lookup_convoy_by_code*', (r) => r.fulfill(json(CONVOY)));
  let named = '';
  await page.route('**/rest/v1/profiles*', (r) => {
    if (r.request().method() === 'POST') named = JSON.parse(r.request().postData() || '{}').display_name ?? named;
    if (r.request().method() === 'OPTIONS') return r.fulfill(json({}));
    return r.fulfill(json(r.request().method() === 'GET' ? { display_name: named || null } : [], r.request().method() === 'POST' ? 201 : 200));
  });
  await page.route('**/rest/v1/convoy_members*', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill(json({}));
    if (r.request().method() === 'POST') return r.fulfill(json([], 201));
    if ((r.request().headers()['prefer'] || '').includes('count')) return r.fulfill({ ...json([]), headers: { 'access-control-allow-origin': '*', 'content-range': '*/1' } });
    return r.fulfill(json([
      { id: 'm1', user_id: CONVOY.leader_id, joined_at: new Date().toISOString(), has_navigated: false, accent_color: 'orange', profiles: { display_name: 'Sam' } },
      { id: 'm2', user_id: ANON, joined_at: new Date().toISOString(), has_navigated: false, accent_color: 'orange', profiles: { display_name: named } },
    ]));
  });
  await page.addInitScript(() => localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true })));

  await page.goto(`/join?code=${CONVOY.code}&r=${CONVOY.leader_id}.abcdefgh`);
  await expect(page.getByRole('heading', { name: 'Join the ride' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(CONVOY.code)).toBeVisible();
  await page.getByLabel('Your name').fill('Jo');
  await page.getByRole('checkbox').click();
  await page.getByRole('button', { name: /join the ride/i }).click();
  await expect(page).toHaveURL(/\/lobby/, { timeout: 20_000 });
  expect(named).toBe('Jo');
  const stored = await page.evaluate(() => ({ guest: localStorage.getItem('blacktop_guest'), profile: localStorage.getItem('blacktop_profile'), settings: JSON.parse(localStorage.getItem('blacktop-settings') || '{}') }));
  expect(stored.profile).toBeNull();
  expect(stored.guest).toContain('"Jo"');
  // The newcomer's setup: nothing that keeps anything.
  expect(stored.settings).toMatchObject({ garageEnabled: false, collectiblesEnabled: false, blacktopWorldEnabled: false, autoRescueEnabled: false, rescueToConvoy: true, speedFocusEnabled: true });
  await expectHealthy(page, errors);
});

test("a guest's ride ends on its receipt, and Done leaves nothing behind", async ({ page, errors }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-guest')) return;
    sessionStorage.setItem('e2e-guest', '1');
    localStorage.setItem('blacktop_guest', JSON.stringify({
      name: 'Jo', since: new Date().toISOString(),
      receipt: { endedAt: new Date().toISOString(), convoy: true, passenger: null, stats: { duration: 3600, distance: 42.5, maxSpeed: 70, averageSpeed: 42.5 } },
    }));
    localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
  });
  await page.goto('/');
  await expect(page.getByText(/Thanks for riding, Jo/)).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: /^save$/i })).toBeVisible();
  await page.getByRole('button', { name: /^done$/i }).click();
  // Back to the welcome screen, with nothing of the guest kept.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('blacktop_guest') === null && !localStorage.getItem('blacktop-settings')).catch(() => false), { timeout: 20_000 }).toBe(true);
  await page.waitForLoadState();
  await expect(page.getByText(/Thanks for riding/)).toHaveCount(0);
  await expectHealthy(page, errors);
});
