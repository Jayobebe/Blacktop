import { test, expect, expectHealthy } from './fixtures';

/**
 * A rider on the move drags the map: it goes with the finger and stays there (no route), until
 * recentre takes the rider back. (The follow camera moves the map every frame, which used to reset MapLibre's
 * gestures, so while moving the map couldn't be dragged at all.)
 */
test('the map can be dragged while moving, and recentre brings the rider back', async ({ page, signedIn, errors }) => {
  void signedIn;
  await page.addInitScript(() => {
    const t0 = Date.now();
    const watching: (((p: unknown) => void) | null)[] = [];
    const fix = () => ({ timestamp: Date.now(), coords: { latitude: 53.74 + ((Date.now() - t0) / 1000) * (20 / 111_320), longitude: -2.95, accuracy: 5, speed: 20, heading: 0, altitude: null, altitudeAccuracy: null } });
    setInterval(() => watching.forEach((c) => c?.(fix())), 1000);
    Object.defineProperty(navigator, 'geolocation', {
      value: { watchPosition: (c: (p: unknown) => void) => watching.push(c), clearWatch: (i: number) => void (watching[i - 1] = null), getCurrentPosition: (c: (p: unknown) => void) => c(fix()) },
    });
  });
  await page.goto('/');
  await page.locator('canvas').first().waitFor();
  await page.waitForTimeout(2000);
  await page.getByRole('button', { name: /map/i }).first().click();
  const pin = page.locator('.blacktop-user-marker');
  await expect(pin).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(4000);
  const x = async () => (await pin.boundingBox())!.x;
  const home = await x();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at == null ? [] : [{ x: at, y: 420, id: 1 }] });
  await touch('touchStart', 120);
  for (let i = 1; i <= 20; i++) {
    await touch('touchMove', 120 + i * 7);
    await page.waitForTimeout(25);
  }
  expect((await x()) - home).toBeGreaterThan(90);
  await touch('touchEnd');
  await page.waitForTimeout(500);
  await page.locator('.maplibregl-ctrl-geolocate').click();
  await expect.poll(async () => Math.abs((await x()) - home), { timeout: 12_000 }).toBeLessThan(6);
  await expectHealthy(page, errors);
});
