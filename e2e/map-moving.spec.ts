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

/** Guided, nothing of the route already ridden shows behind the pin, which runs ahead of the last fix. */
test('the route is gone behind the pin while riding it', async ({ page, signedIn, errors }, info) => {
  test.setTimeout(120_000); // GitHub's machines draw the map slowly
  void signedIn;
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('**/functions/v1/place-search', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const body = JSON.parse(r.request().postData() || '{}');
    const c = (body.coordinates ?? []) as [number, number][];
    const line = c.length > 1 ? Array.from({ length: 40 }, (_, i) => [c[0][0], c[0][1] + ((c[c.length - 1][1] - c[0][1]) * i) / 39]) : [];
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(body.kind === 'route' ? { geometry: { type: 'LineString', coordinates: line }, distance: 20000, duration: 1200, legs: c.slice(1).map((_, i) => ({ distance: i === c.length - 2 ? 20000 : 0, duration: 600, steps: [] })) } : []) });
  });
  await page.addInitScript(() => {
    localStorage.setItem('blacktop_saved_routes', JSON.stringify([{ id: 'r1', name: 'North', from: { lat: 53.74, lng: -2.95, name: 'Home' }, via: [], to: { lat: 53.92, lng: -2.95, name: 'Garstang' }, distanceMeters: 20000, durationSeconds: 1200, createdAt: new Date().toISOString() }]));
    // The home map's idle check, every 3 s instead of 30: while guiding it let go of the rider each time (to 2026-12-29).
    const every = window.setInterval.bind(window);
    window.setInterval = ((f: TimerHandler, ms?: number, ...a: unknown[]) => every(f, ms === 30_000 ? 3000 : ms, ...a)) as typeof window.setInterval;
    let t0 = 0;
    const watching: (((p: unknown) => void) | null)[] = [];
    const fix = () => ({ timestamp: Date.now(), coords: { latitude: 53.74 + (t0 ? ((Date.now() - t0) / 1000) * (20 / 111_320) : 0), longitude: -2.95, accuracy: 5, speed: t0 ? 20 : 0, heading: 0, altitude: null, altitudeAccuracy: null } });
    (window as unknown as { setOff: () => void }).setOff = () => (t0 = Date.now());
    setInterval(() => watching.forEach((c) => c?.(fix())), 1000);
    Object.defineProperty(navigator, 'geolocation', {
      value: { watchPosition: (c: (p: unknown) => void) => watching.push(c), clearWatch: (i: number) => void (watching[i - 1] = null), getCurrentPosition: (c: (p: unknown) => void) => c(fix()) },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /open the map|open map/i }).first().click();
  await page.locator('[data-tip="map-search"] input').first().click({ timeout: 20_000 });
  await page.getByRole('button', { name: /North Saved route/ }).click();
  await page.waitForTimeout(4000);
  await page.evaluate(() => (window as unknown as { setOff: () => void }).setOff());
  await page.waitForTimeout(6000);
  const pin = page.locator('.blacktop-user-marker');
  /** Rows of the picture with the accent in them, in a strip as wide as the line, from the pin's middle. */
  const lit = async (from: number, to: number) => {
    const b = (await pin.boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    const shot = await page.screenshot({ clip: { x: x - 14, y: y + Math.min(from, to), width: 28, height: Math.abs(to - from) } });
    return page.evaluate(async (png) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      const rows = new Set<number>();
      for (let i = 0; i < d.length; i += 4) if (d[i] > 180 && d[i + 1] > 90 && d[i + 1] < 200 && d[i + 2] < 90) rows.add(Math.floor(i / 4 / img.width));
      return rows.size / img.height;
    }, shot.toString('base64'));
  };
  // The camera has the rider: the pin stays where it is on the screen.
  await expect.poll(async () => Math.abs((await pin.boundingBox())!.y - 610), { timeout: 20_000 }).toBeLessThan(40);
  const seat = (await pin.boundingBox())!.y;
  for (let i = 0; i < 8; i++) {
    await page.waitForTimeout(500);
    expect(Math.abs((await pin.boundingBox())!.y - seat)).toBeLessThan(12);
  }
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('guided.png') });
  // The road ahead is lit all the way; behind, from the pin's own edge, not at all, however often it's looked at.
  expect(await lit(-110, -45)).toBeGreaterThan(0.9);
  for (let i = 0; i < 5; i++) {
    expect(await lit(26, 90)).toBe(0);
    await page.waitForTimeout(270);
  }
  await expectHealthy(page, errors);
});
