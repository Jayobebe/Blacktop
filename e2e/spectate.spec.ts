import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

/** Spectating: two riders' phones sending as they do (every 2 s and every 6 s); the map stays on the one followed and both pins move steadily. */
test('the spectator map rides steadily with the rider it follows', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  const server = newRealtime();
  await fakeRealtime(page, server);
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  await page.goto('/spectate/c1');
  await expect.poll(() => server.heard.some((h) => h.includes('spectate:c1')), { timeout: 15_000 }).toBe(true);
  const t0 = Date.now();
  const ride = (name: string, ahead: number, rider: string) => ({
    name, vehicle: 'motorcycle', lat: 53.74 + (((Date.now() - t0) / 1000) * 20 + ahead) / 111_320, lng: -2.95, heading: 0, speed: 44.7, maxSpeed: null, distance: 3, duration: 300, paused: false,
    lean: null, maxLean: null, g: null, maxG: null, destination: 'Beacon Fell', riders: 2, at: Date.now() + 3_600_000, rider, color: 'orange',
  });
  const lead = () => server.say('spectate:c1', 'live', ride('Sam', 0, 'sam'));
  const mate = () => server.say('spectate:c1', 'rider', ride('Jo', 80, 'jo'));
  lead();
  mate();
  const beats = [setInterval(lead, 2000), setInterval(mate, 6000)];
  try {
    await expect(page.locator('.spectate-marker')).toBeVisible();
    await page.waitForTimeout(5000);
    const steps = await page.evaluate(
      () =>
        new Promise<{ frames: number; sam: number; jo: number }>((done) => {
          const out = { frames: 0, sam: 0, jo: 0 };
          const at = (el?: Element | null) => {
            const r = el!.getBoundingClientRect();
            return [r.x + r.width / 2, r.y + r.height / 2];
          };
          let was: number[][] | null = null;
          const end = performance.now() + 7000;
          const look = () => {
            const now = [at(document.querySelector('.spectate-marker')), at([...document.querySelectorAll('.maplibregl-marker')].find((m) => m.textContent?.startsWith('Jo'))?.querySelector('.rider-pin-dot'))];
            if (was) {
              out.frames++;
              out.sam = Math.max(out.sam, Math.hypot(now[0][0] - was[0][0], now[0][1] - was[0][1]));
              out.jo = Math.max(out.jo, Math.hypot(now[1][0] - was[1][0], now[1][1] - was[1][1]));
            }
            was = now;
            if (performance.now() < end) requestAnimationFrame(look);
            else done(out);
          };
          look();
        }),
    );
    await page.screenshot({ path: info.outputPath('spectate.png') });
    console.log(steps);
    expect(steps.frames).toBeGreaterThan(30);
    expect(steps.sam).toBeLessThan(4);
    expect(steps.jo).toBeLessThan(6);
    // Moving to the other rider brings the map to them.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText('Jo', { exact: true })).toBeVisible();
    await page.waitForTimeout(2500);
    const box = (await page.locator('.spectate-marker').boundingBox())!;
    const view = page.viewportSize()!;
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(15);
    expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(40);
  } finally {
    beats.forEach(clearInterval);
  }
  await expectHealthy(page, errors);
});
