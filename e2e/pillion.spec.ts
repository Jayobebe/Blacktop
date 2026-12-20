import { test, expect, expectHealthy } from './fixtures';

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

test("a passenger's screen: the map, the pace notes as cards, the buttons in banks", async ({ page, context, signedIn, errors }, info) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: LAT0, longitude: LNG0, accuracy: 5 });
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
  let asked = 0;
  await page.route('**/functions/v1/place-search', (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '' });
    if (body.kind !== 'route') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{}' });
    asked++;
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify({ geometry: { type: 'LineString', coordinates: ROUTE.coordinates }, distance: 2600, duration: 260, legs: [{ distance: 2600, duration: 260, steps: ROUTE.steps }] }),
    });
  });

  // SHOTS=1: the real basemap, for screenshots (tests otherwise stay off the internet).
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  await page.goto('/pillion');
  const notes = page.locator('[data-tip="pillion-notes"]');
  // The first call: the left 4 into the right 2, joined.
  await expect(notes.getByRole('group')).toHaveAttribute('aria-label', /Left 4 into right 2/, { timeout: 30_000 });
  expect(asked).toBeGreaterThan(0);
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
