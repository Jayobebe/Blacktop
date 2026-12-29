import type { Page } from '@playwright/test';
import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

/**
 * The passenger screen in thirds: the map, the pace notes for the road ahead as cards, and the
 * buttons in banks over rescue. A convoy going somewhere, a made-up twisty route from the made-up
 * routing server, and this phone's GPS at its start: the cards are the corners, in order, joined
 * where they come together, and throwing the top card away shows the next.
 */
const ME = '00000000-0000-4000-8000-000000000e2e';
const SAM = '00000000-0000-4000-8000-00000000005a';
const CONVOY = '00000000-0000-4000-8000-0000000000c0';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const LAT0 = 53.74;
const LNG0 = -2.95;
const M_LAT = 111_320;
const M_LNG = M_LAT * Math.cos((LAT0 * Math.PI) / 180);

type Piece = { straight: number } | { radius: number; turn: number } | { junction: number };
/** A road drawn by a pen from the start, north first: straights, bends and a turn at a junction. */
function road(pieces: Piece[]) {
  let x = 0;
  let y = 0;
  let h = 0;
  const pts: [number, number][] = [[LNG0, LAT0]];
  const steps: object[] = [{ type: 'depart', modifier: null, exit: null, location: [LNG0, LAT0], name: '', ref: '', rotary: '', distance: 0, duration: 0 }];
  const at = () => [LNG0 + x / M_LNG, LAT0 + y / M_LAT] as [number, number];
  const step = (d: number) => {
    x += Math.sin((h * Math.PI) / 180) * d;
    y += Math.cos((h * Math.PI) / 180) * d;
    pts.push(at());
  };
  for (const p of pieces) {
    if ('straight' in p) for (let d = 0; d < p.straight; d += 10) step(10);
    else if ('radius' in p) {
      const arc = (Math.abs(p.turn) * Math.PI * p.radius) / 180;
      const n = Math.ceil(arc / 4);
      for (let i = 0; i < n; i++) {
        h += p.turn / n / 2;
        step(arc / n);
        h += p.turn / n / 2;
      }
    } else {
      steps.push({ type: 'turn', modifier: p.junction > 0 ? 'right' : 'left', exit: null, location: at(), name: 'Mill Lane', ref: '', rotary: '', distance: 0, duration: 0 });
      h += p.junction;
    }
  }
  steps.push({ type: 'arrive', modifier: null, exit: null, location: pts[pts.length - 1], name: '', ref: '', rotary: '', distance: 0, duration: 0 });
  return { coordinates: pts, steps };
}

const ROUTE = road([
  { straight: 250 }, { radius: 100, turn: -70 }, { straight: 40 }, { radius: 40, turn: 80 },
  { straight: 400 }, { junction: 90 }, { straight: 300 }, { radius: 15, turn: -170 }, { straight: 300 },
  { radius: 200, turn: 45 }, { straight: 500 },
]);
const END = ROUTE.coordinates[ROUTE.coordinates.length - 1];
const convoy = {
  id: CONVOY, code: 'ABC123', name: "Sam's Convoy", leader_id: SAM, destination_name: 'Beacon Fell', destination_address: null,
  destination_lat: END[1], destination_lng: END[0], is_active: true, is_paused: false, ride_ended_at: null, ride_started_at: '2026-12-01T10:00:00Z', is_listed: false,
};
const member = (user_id: string, name: string) => ({ id: user_id, user_id, convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', has_navigated: false, accent_color: 'orange', profiles: { display_name: name } });

/** In Sam's convoy as a passenger, going somewhere down the made-up road; `asked` counts the routes asked for. */
async function inConvoy(page: Page) {
  await page.addInitScript(([id]) => {
    localStorage.setItem('blacktop_active_convoy_id', id);
    localStorage.setItem('blacktop_ride_role', JSON.stringify({ role: 'pillion', riding: true }));
    localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
  }, [CONVOY] as const);
  await page.route('**/rest/v1/convoys**', (r) => {
    const one = (r.request().headers()['accept'] || '').includes('vnd.pgrst.object');
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(one ? convoy : [convoy]) });
  });
  await page.route('**/rest/v1/convoy_members**', (r) => {
    const req = r.request();
    const url = decodeURIComponent(req.url());
    const rows = url.includes('convoys!inner') ? [{ convoy_id: CONVOY, joined_at: '2026-12-01T10:00:00Z', convoys: convoy }] : [member(SAM, 'Sam'), member(ME, 'E2E Rider')];
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(req.method() === 'OPTIONS' ? {} : rows) });
  });
  const count = { asked: 0 };
  await page.route('**/functions/v1/place-search', (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '' });
    if (body.kind !== 'route') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{}' });
    count.asked++;
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ geometry: { type: 'LineString', coordinates: ROUTE.coordinates }, distance: 2600, duration: 260, legs: [{ distance: 2600, duration: 260, steps: ROUTE.steps }] }),
    });
  });
  // SHOTS=1: the real basemap, for screenshots (tests otherwise stay off the internet).
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  return count;
}

test("a passenger's screen: the map, the pace notes as cards, the buttons in banks", async ({ page, context, signedIn, errors }, info) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: LAT0, longitude: LNG0, accuracy: 5 });
  const count = await inConvoy(page);
  await page.goto('/pillion');
  const notes = page.locator('[data-tip="pillion-notes"]');
  // The first call: the left 4 into the right 2, joined.
  await expect(notes.getByRole('group')).toHaveAttribute('aria-label', /Left 4 into right 2/, { timeout: 30_000 });
  expect(count.asked).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Open the map' })).toBeVisible();
  await expect(page.getByText('Hold to request rescue')).toBeVisible();
  await page.waitForTimeout(process.env.SHOTS ? 6000 : 500);
  await page.screenshot({ path: info.outputPath('pillion-1.png') });

  // Thrown away by hand: the junction's right 2 comes up, and Back to now returns.
  const card = notes.getByRole('group');
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 200, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(notes.getByRole('group')).toHaveAttribute('aria-label', /^Right 2$/);
  await expect(page.getByRole('button', { name: 'Back to now' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('pillion-2.png') });

  // The buttons' second bank.
  await page.getByRole('tab', { name: 'Reactions' }).click();
  await expect(page.getByRole('button', { name: /Wave/ })).toBeInViewport();
  await expect(page.getByRole('tab', { name: 'More' })).toBeVisible();
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('pillion-3.png') });

  // The map opens full screen from its slot, and closes back into it.
  await page.getByRole('button', { name: 'Open the map' }).click();
  await expect(page.getByRole('dialog', { name: 'Map' })).toBeVisible();
  await page.waitForTimeout(process.env.SHOTS ? 4000 : 500);
  await page.screenshot({ path: info.outputPath('pillion-4.png') });
  await page.getByRole('button', { name: 'Back to ride' }).click();
  await expect(page.getByRole('dialog', { name: 'Map' })).toHaveCount(0);
  await expectHealthy(page, errors);
});

test('riding: a passed corner throws its own card away, and pins move steadily', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  test.setTimeout(90_000);
  const server = newRealtime();
  await fakeRealtime(page, server);
  await inConvoy(page);
  const SPEED = 20;
  // This phone's GPS, a fix a second down the road from the moment the test says go.
  await page.addInitScript(
    ([line, speed, mLat, mLng]) => {
      const w = window as unknown as { go?: number; spot: (d: number) => { lat: number; lng: number; h: number } };
      w.spot = (d) => {
        for (let i = 1; i < line.length; i++) {
          const e = (line[i][0] - line[i - 1][0]) * mLng;
          const n = (line[i][1] - line[i - 1][1]) * mLat;
          const len = Math.hypot(e, n);
          if (d <= len) return { lng: line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * d) / len, lat: line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * d) / len, h: ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360 };
          d -= len;
        }
        return { lng: line[line.length - 1][0], lat: line[line.length - 1][1], h: 0 };
      };
      const fix = () => {
        const at = w.spot(w.go ? ((Date.now() - w.go) / 1000) * speed : 0);
        return { timestamp: Date.now(), coords: { latitude: at.lat, longitude: at.lng, accuracy: 5, speed: w.go ? speed : 0, heading: w.go ? at.h : null, altitude: null, altitudeAccuracy: null } };
      };
      const watching: (((p: unknown) => void) | null)[] = [];
      setInterval(() => watching.forEach((c) => c?.(fix())), 1000);
      Object.defineProperty(navigator, 'geolocation', {
        value: { watchPosition: (c: (p: unknown) => void) => { c(fix()); return watching.push(c); }, clearWatch: (i: number) => void (watching[i - 1] = null), getCurrentPosition: (c: (p: unknown) => void) => c(fix()) },
      });
    },
    [ROUTE.coordinates, SPEED, M_LAT, M_LNG] as const,
  );
  await page.goto('/pillion');
  const top = page.locator('[data-tip="pillion-notes"]').getByRole('group');
  await expect(top).toHaveAttribute('aria-label', /Left 4 into right 2/, { timeout: 30_000 });
  const topic = `convoy-live:${CONVOY}`;
  await expect.poll(() => server.heard.some((h) => h.includes(topic)), { timeout: 15_000 }).toBe(true);
  const go = await page.evaluate(() => ((window as unknown as { go: number }).go = Date.now()));
  // Sam, 60 m ahead: an update every four seconds, as a rider's phone sends them.
  const sam = async () => {
    const at = await page.evaluate((d) => (window as unknown as { spot: (d: number) => { lat: number; lng: number; h: number } }).spot(d), ((Date.now() - go) / 1000) * SPEED + 60);
    server.say(topic, 'stats', { u: SAM, s: Math.round(SPEED * 2.237), t: 50, d: 1, w: 0, lat: at.lat, lng: at.lng, h: at.h });
  };
  await sam();
  const beat = setInterval(() => void sam().catch(() => {}), 4000);
  try {
    // Every change of the top card, and where the two pins are drawn, frame by frame.
    await page.evaluate(() => {
      const w = window as unknown as { cards: string[]; pins: { bike: number[]; sam: number[]; t: number }[] };
      w.cards = [];
      w.pins = [];
      const look = () => {
        const label = document.querySelector('[data-tip="pillion-notes"] [role="group"]')?.getAttribute('aria-label');
        if (label && w.cards[w.cards.length - 1] !== label) w.cards.push(label);
        const at = (el: Element | null | undefined) => {
          const r = el?.getBoundingClientRect();
          return r ? [r.x + r.width / 2, r.y + r.height / 2] : null;
        };
        const bike = at(document.querySelector('.passenger-map .spectate-marker'));
        const samPin = at([...document.querySelectorAll('.passenger-map .maplibregl-marker')].find((m) => m.textContent === 'Sam')?.querySelector('.rider-pin-dot'));
        if (bike && samPin) w.pins.push({ bike, sam: samPin, t: performance.now() });
        requestAnimationFrame(look);
      };
      look();
    });
    await page.waitForTimeout(9000);
    await page.screenshot({ path: info.outputPath('riding-portrait.png') });
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(3000);
    await page.screenshot({ path: info.outputPath('riding-landscape.png') });
    // Past the first pair of corners: that card goes and the junction's right 2 is up, once.
    await expect(top).toHaveAttribute('aria-label', /^Right 2$/, { timeout: 30_000 });
    await page.waitForTimeout(150);
    await page.screenshot({ path: info.outputPath('riding-throw.png') });
    await page.waitForTimeout(3000);
    const seen = await page.evaluate(() => (window as unknown as { cards: string[] }).cards);
    expect(seen).toHaveLength(2);
    // On the straight before the corners the bike holds its place on the map, and Sam's pin creeps, never leaps.
    const pins = await page.evaluate(() => (window as unknown as { pins: { bike: number[]; sam: number[]; t: number }[] }).pins);
    const steady = pins.filter((p) => p.t > pins[0].t + 4000 && p.t < pins[0].t + 9000);
    const leap = (k: 'bike' | 'sam') => Math.max(...steady.slice(1).map((p, i) => Math.hypot(p[k][0] - steady[i][k][0], p[k][1] - steady[i][k][1])));
    console.log(`frames ${steady.length}, biggest step: bike ${leap('bike').toFixed(1)} px, Sam ${leap('sam').toFixed(1)} px`);
    expect(steady.length).toBeGreaterThan(20);
    expect(leap('bike')).toBeLessThan(6);
    expect(leap('sam')).toBeLessThan(8);
    if (process.env.SHOTS) {
      for (const [w, h, n] of [[667, 375, 'small'], [932, 430, 'big']] as const) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(1200);
        await page.screenshot({ path: info.outputPath(`landscape-${n}.png`) });
      }
      await page.getByRole('tab', { name: 'Reactions' }).click();
      await page.waitForTimeout(700);
      await page.screenshot({ path: info.outputPath('landscape-reactions.png') });
      await page.setViewportSize({ width: 320, height: 568 });
      await page.waitForTimeout(1200);
      await page.screenshot({ path: info.outputPath('portrait-tiny.png') });
    }
  } finally {
    clearInterval(beat);
  }
  await expectHealthy(page, errors);
});
