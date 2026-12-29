import type { Page } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const ID = 'a1b2c3d4e5'.repeat(4);
const answer = (page: Page, fn: string, body: () => unknown) =>
  page.route(`**/rest/v1/rpc/${fn}`, (r) => (r.request().method() === 'OPTIONS' ? r.fulfill({ status: 200, headers: CORS }) : r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body()) })));
const tiles = async (page: Page) => {
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
};

test('family follow a ride with no account: live, a call for help, then arrived safe', async ({ page, errors }, info) => {
  test.setTimeout(90_000);
  const server = newRealtime();
  await fakeRealtime(page, server);
  await tiles(page);
  let stands: object | null = { name: 'Sam', status: 'live', startedAt: new Date().toISOString(), endedAt: null };
  await answer(page, 'follow_public', () => stands);
  const shot = (name: string) => (process.env.SHOTS ? page.waitForTimeout(3500).then(() => page.screenshot({ path: info.outputPath(`${name}.png`) })) : null);

  await page.goto(`/follow/${ID}`);
  await expect(page.getByRole('heading', { name: 'Waiting for Sam' })).toBeVisible({ timeout: 20_000 });
  // It says it's here, and says nothing about who.
  await expect.poll(() => server.heard.some((h) => h.includes(`follow:${ID}`) && h.includes('track'))).toBe(true);
  const topic = `follow:${ID}`;
  const mate = (i: number, name: string, color: string, dLat: number) => ({ i, name, color, lat: 53.3405 + dLat, lng: -1.7769, heading: 0 });
  server.say(topic, 'here', { lat: 53.3405, lng: -1.7769, heading: 0, paused: false, color: 'orange', distance: 38.4, to: 'Bakewell', eta: Date.now() + 25 * 60_000, riders: 4, speed: 140, mates: [mate(1, 'Jo', 'green', 0.0012), mate(2, 'Kit', 'blue', -0.0012)] });
  await expect(page.getByRole('heading', { name: 'Sam is on the way to Bakewell' })).toBeVisible();
  await expect(page.getByText(/There about/)).toBeVisible();
  await expect(page.getByText('With Jo, Kit and 1 more')).toBeVisible();
  await expect(page.locator('.rider-pin-dot')).toHaveCount(3, { timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(/140|mph|km\/h/);
  await shot('live');
  if (process.env.SHOTS) {
    for (const [w, h] of [[320, 568], [844, 390]]) {
      await page.setViewportSize({ width: w, height: h });
      await shot(`live-${w}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
  }

  stands = { ...stands, status: 'help' };
  server.say(topic, 'changed', {});
  await expect(page.getByRole('heading', { name: 'Sam has called for help' })).toBeVisible();
  await shot('help');

  stands = { ...stands, status: 'ended', endedAt: new Date().toISOString() };
  server.say(topic, 'changed', {});
  await expect(page.getByRole('heading', { name: "Sam's ride has finished" })).toBeVisible();
  await expect(page.getByText('ARRIVED SAFE')).toHaveCount(0);
  await shot('ended');

  // The page is still open when the rider says so.
  stands = { ...stands, status: 'arrived' };
  await expect.poll(async () => { server.say(topic, 'changed', {}); return page.getByText('ARRIVED SAFE').count(); }, { timeout: 15_000 }).toBe(1);
  await shot('arrived');

  stands = null;
  await page.reload();
  await expect(page.getByText('This link has ended')).toBeVisible({ timeout: 20_000 });
  await expectHealthy(page, errors);
});

test('a rider makes a link, sends only while watched, and says they have arrived', async ({ page, context, signedIn, errors }, info) => {
  test.setTimeout(120_000);
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.74, longitude: -2.95, accuracy: 5 });
  const server = newRealtime();
  await fakeRealtime(page, server);
  await tiles(page);
  await answer(page, 'my_follow', () => []);
  await answer(page, 'start_follow', () => [{ id: ID, expires_at: new Date(Date.now() + 86_400_000).toISOString() }]);
  const told: string[] = [];
  let signal = false;
  await page.route('**/rest/v1/rpc/set_follow_status', async (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS });
    if (!signal) return r.abort();
    told.push((r.request().postDataJSON() as { _status: string })._status);
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: 'true' });
  });
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const settings = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
    localStorage.setItem('blacktop-settings', JSON.stringify({ ...settings, emergencyContactName: 'Mum', emergencyContactPhone: '07700900123', parkedSpotEnabled: false }));
    localStorage.setItem('blacktop_active_ride', JSON.stringify({
      isActive: true, startedAt: new Date(Date.now() - 900_000).toISOString(), isConvoyMode: false, isPaused: false, currentSpeed: 0, maxSpeed: 41, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
      distance: 7.5, duration: 900, gpsPoints: [{ lat: 53.7, lng: -2.95, speed: 40, timestamp: Date.now() - 500_000 }, { lat: 53.74, lng: -2.95, speed: 0, timestamp: Date.now() }], gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
    }));
  });
  await page.goto('/ride');
  await page.locator('[data-tip="ride-follow"]:visible').first().click({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Make a link' }).click();
  await expect(page.getByText('The link is on. Nobody has it open right now.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Text Mum' })).toBeVisible();
  const sent = () => server.heard.filter((h) => h.includes(`follow:${ID}`) && h.includes('here'));
  // Nobody there: nothing goes.
  await page.waitForTimeout(6500);
  expect(sent()).toHaveLength(0);
  await expect.poll(async () => { server.present!(`follow:${ID}`, ['v1']); return page.getByText('1 person is watching').count(); }, { timeout: 10_000 }).toBe(1);
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('sheet.png') });
  await expect.poll(() => sent().length, { timeout: 10_000 }).toBeGreaterThan(0);
  expect(sent()[0]).toContain('53.74');
  expect(sent().join()).not.toMatch(/speed|00000000-0000/i);
  await page.keyboard.press('Escape');

  // The end, with no signal: kept, and told once there is some.
  const end = page.locator('[data-tip="end-ride"]:visible').first();
  await end.click();
  await page.locator('[data-tip="end-ride"]:visible').first().click();
  await expect(page.getByText("Let whoever's following know?")).toBeVisible({ timeout: 20_000 });
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('wrapup.png') });
  await page.getByRole('button', { name: "I've arrived safe" }).click();
  await expect(page.getByText('Their page changes as soon as your phone has signal.')).toBeVisible();
  signal = true;
  await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.getByText("Their page says you've arrived safe.")).toBeVisible({ timeout: 25_000 });
  expect(told[told.length - 1]).toBe('arrived');
  await expectHealthy(page, errors);
});
