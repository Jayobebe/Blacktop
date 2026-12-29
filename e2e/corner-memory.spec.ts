import { test, expect, expectHealthy } from './fixtures';
import { LAT0, LNG0, M_LAT, M_LNG, road } from './made-road';

/** A road ridden before: its corner report says how this ride went against the others, and the rally voice warns of the corner that's gone badly. */
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const ROUTE = road([{ straight: 400 }, { radius: 60, turn: -80 }, { straight: 500 }, { radius: 45, turn: 90 }, { straight: 500 }]);
const LINE = ROUTE.coordinates;

/** The road ridden at `mph`, a fix a second; `grabby` brakes hard once turned in to the second corner (about 985 to 1055 m). */
function ridden(id: string, daysAgo: number, mph: number, grabby: boolean) {
  const start = Date.now() - daysAgo * 864e5;
  const gpsPoints: object[] = [];
  let [i, left, along] = [1, 0, 0];
  for (let t = 0; i < LINE.length; t++) {
    const [a, b] = [LINE[i - 1], LINE[i]];
    const len = Math.hypot((b[0] - a[0]) * M_LNG, (b[1] - a[1]) * M_LAT);
    const through = (along - 990) / 60;
    const v = grabby && through > 0.1 && through < 1.3 ? mph * (1 - 0.65 * Math.min(1, through)) : mph;
    gpsPoints.push({ lat: a[1] + ((b[1] - a[1]) * left) / len, lng: a[0] + ((b[0] - a[0]) * left) / len, speed: v, timestamp: start + t * 1000 });
    let go = v * 0.44704;
    along += go;
    while (i < LINE.length) {
      const seg = Math.hypot((LINE[i][0] - LINE[i - 1][0]) * M_LNG, (LINE[i][1] - LINE[i - 1][1]) * M_LAT);
      if (left + go < seg) {
        left += go;
        break;
      }
      go -= seg - left;
      left = 0;
      i++;
    }
  }
  return { id, startedAt: new Date(start).toISOString(), endedAt: new Date(start + gpsPoints.length * 1000).toISOString(), isConvoyRide: false, distance: 1, duration: gpsPoints.length, averageSpeed: mph, maxSpeed: mph, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints };
}

test('corners ridden before: the report compares them, and the rally voice says which was rough', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  test.setTimeout(90_000);
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  await page.route('**/functions/v1/place-search', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const kind = JSON.parse(r.request().postData() || '{}').kind;
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(kind === 'route' ? { geometry: { type: 'LineString', coordinates: LINE }, distance: 1560, duration: 90, legs: [{ distance: 1560, duration: 90, steps: ROUTE.steps }] } : []) });
  });
  const rides = [ridden('tidy', 1, 30, false), ridden('g3', 2, 28, true), ridden('g2', 3, 33, true), ridden('g1', 4, 30, true)];
  await page.addInitScript(
    ([rides, line, mLat, mLng]) => {
      const w = window as unknown as { said: string[]; go?: number };
      w.said = [];
      speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
        w.said.push(u.text);
        setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 50);
      };
      if (!localStorage.getItem('blacktop_rides')) localStorage.setItem('blacktop_rides', JSON.stringify(rides));
      const end = line[line.length - 1];
      localStorage.setItem('blacktop_saved_routes', JSON.stringify([{ id: 'r1', name: 'Mill road', from: { lat: line[0][1], lng: line[0][0], name: 'Home' }, via: [], to: { lat: end[1], lng: end[0], name: 'Mill' }, distanceMeters: 1560, durationSeconds: 90, createdAt: new Date().toISOString() }]));
      const s = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...s, navVoiceEnabled: true, navVoiceStyle: 'rally', leanAngleEnabled: true }));
      const spot = (d: number) => {
        for (let i = 1; i < line.length; i++) {
          const [e, n] = [(line[i][0] - line[i - 1][0]) * mLng, (line[i][1] - line[i - 1][1]) * mLat];
          const len = Math.hypot(e, n);
          if (d <= len) return { lng: line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * d) / len, lat: line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * d) / len, h: ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360 };
          d -= len;
        }
        return { lng: end[0], lat: end[1], h: 0 };
      };
      const fix = () => {
        const at = spot(w.go ? ((Date.now() - w.go) / 1000) * 25 : 0);
        return { timestamp: Date.now(), coords: { latitude: at.lat, longitude: at.lng, accuracy: 5, speed: w.go ? 25 : 0, heading: w.go ? at.h : null, altitude: null, altitudeAccuracy: null } };
      };
      const watching: (((p: unknown) => void) | null)[] = [];
      setInterval(() => watching.forEach((c) => c?.(fix())), 1000);
      Object.defineProperty(navigator, 'geolocation', { value: { watchPosition: (c: (p: unknown) => void) => { c(fix()); return watching.push(c); }, clearWatch: (i: number) => void (watching[i - 1] = null), getCurrentPosition: (c: (p: unknown) => void) => c(fix()) } });
    },
    [rides, LINE, M_LAT, M_LNG] as const,
  );
  await page.goto('/ride/tidy');
  await expect(page.getByText("You've ridden 2 of these corners before.")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Ridden 3 times before · smoother than your usual')).toHaveCount(1);
  await page.getByText("You've ridden 2 of these corners before.").scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('report.png') });

  // Without the tidy ride, the second corner has gone badly every time.
  await page.evaluate(() => localStorage.setItem('blacktop_rides', JSON.stringify(JSON.parse(localStorage.getItem('blacktop_rides')!).filter((r: { id: string }) => r.id !== 'tidy'))));
  await page.goto('/');
  await page.getByRole('button', { name: /open the map|open map/i }).first().click();
  await page.locator('[data-tip="map-search"] input').first().click({ timeout: 20_000 });
  await page.getByRole('button', { name: /Mill road Saved route/ }).click();
  await page.waitForTimeout(3000);
  await page.evaluate(() => ((window as unknown as { go: number }).go = Date.now()));
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  await expect.poll(said, { timeout: 45_000 }).toContain('Right 2. Rough last time.');
  expect(await said()).toContain('Left 3');
  await expectHealthy(page, errors);
});
