import { test, expect, expectHealthy } from './fixtures';

const PLACE = { id: 'p1', name: 'Lytham Windmill', address: 'Lytham', lat: 53.7367, lng: -2.955, createdAt: 1 };

test.describe('rides', () => {
  test('a lobby Navigate opens the map on the place, the map having been opened before', async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.addInitScript((p) => localStorage.setItem('blacktop_saved_pois', JSON.stringify([p])), PLACE);
    await page.goto('/');
    // The map opened once and closed: it stays mounted, hidden.
    await page.getByRole('button', { name: /open the map|open map/i }).first().click();
    await expect(page.getByPlaceholder('Search destination...')).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Close map' }).click();
    // Through the app, so the hidden map is kept.
    await page.evaluate(() => {
      history.pushState({}, '', '/solo-lobby');
      dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    });
    const search = page.locator('[data-tip="solo-destination"] input').first();
    await search.click();
    await page.getByText(PLACE.name).first().click();
    await page.getByRole('button', { name: /^navigate$/i }).click();
    await expect(page).toHaveURL(/\/ride$/);
    // The map is up, guiding to it.
    await expect(page.getByRole('button', { name: /exit map/i })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(PLACE.name).locator('visible=true').first()).toBeVisible({ timeout: 20_000 });
    await expectHealthy(page, errors);
  });

  test('a five-hour ride saved part-way is picked up whole, ended, and kept', async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e-long')) return;
      sessionStorage.setItem('e2e-long', '1');
      const t0 = Date.now() - 5 * 3600_000;
      const n = 5 * 3600;
      // As an older version saved it: fixes as JSON (one every two seconds, so it fits), sensors packed.
      const gpsPoints = Array.from({ length: n / 2 }, (_, i) => ({ lat: 53.8 + i * 1e-5, lng: -3 + i * 1e-5, speed: 40, timestamp: t0 + i * 2000 }));
      const flat = (v: number) => ({ t0, data: Array.from({ length: n * 8 }, (_, i) => (i % 2 ? v : 250)) });
      localStorage.setItem('blacktop_active_ride', JSON.stringify({
        isActive: true, startedAt: new Date(t0).toISOString(), isConvoyMode: false, isPaused: false, currentSpeed: 40, maxSpeed: 60, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1.3,
        distance: 180, duration: n, gpsPoints, gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2, leanPacked: flat(3), gForcePacked: flat(1.1),
      }));
    });
    await page.goto('/ride');
    const end = page.locator('[data-tip="end-ride"]:visible').first();
    await expect(end).toBeVisible({ timeout: 30_000 });
    // Saved again in pieces, and picked up again after a reload.
    await page.waitForTimeout(12_000);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('blacktop_ride_chunk_')).length)).toBeGreaterThan(10);
    await page.reload();
    await expect(end).toBeVisible({ timeout: 30_000 });
    await end.click();
    await page.locator('[data-tip="end-ride"]:visible').first().click();
    await expect.poll(() => page.evaluate(() => (JSON.parse(localStorage.getItem('blacktop_rides') || '[]') as unknown[]).length), { timeout: 20_000 }).toBe(1);
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('blacktop_ride_chunk_')).length)).toBe(0);
    // The whole track, in a fraction of the room: about nine thousand fixes.
    const size = await page.evaluate(() => (JSON.parse(localStorage.getItem('blacktop_rides') || '[]')[0].pk.p as string).length);
    expect(size).toBeGreaterThan(9000 * 5);
    expect(size).toBeLessThan(9000 * 15);
    const id = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_rides') || '[]')[0].id as string);
    await page.goto(`/ride/${id}`);
    await expect(page.getByText(/GPS points recorded/)).toBeVisible({ timeout: 30_000 });
    expect(Number((await page.getByText(/GPS points recorded/).innerText()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(9000);
    await expectHealthy(page, errors);
  });

  test('a ride saved with no point list (another version, or cut short) still opens and ends', async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.addInitScript(() => {
      if (sessionStorage.getItem('e2e-nopoints')) return;
      sessionStorage.setItem('e2e-nopoints', '1');
      const t0 = Date.now() - 600_000;
      localStorage.setItem('blacktop_active_ride', JSON.stringify({
        isActive: true, startedAt: new Date(t0).toISOString(), isConvoyMode: false, isPaused: false, currentSpeed: 0, maxSpeed: 0, currentLean: 0, maxLeanLeft: 0, maxLeanRight: 0, maxGForce: 1,
        distance: 0, duration: 600, gpsStatus: { accuracy: 5, lastUpdate: null, source: 'device' }, inactivityTimedOut: false, v: 2,
      }));
    });
    await page.goto('/ride');
    const end = page.locator('[data-tip="end-ride"]:visible').first();
    await expect(end).toBeVisible({ timeout: 30_000 });
    await end.click();
    await page.locator('[data-tip="end-ride"]:visible').first().click();
    await expect.poll(() => page.evaluate(() => localStorage.getItem('blacktop_active_ride')), { timeout: 20_000 }).toBeNull();
    await expectHealthy(page, errors);
  });
});
