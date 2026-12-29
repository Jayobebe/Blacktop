import { test, expect, expectHealthy } from './fixtures';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const ROUTE = {
  id: 'r1', name: 'Wet weekend', from: { lat: 52, lng: -2.5, name: 'Home' }, via: [], to: { lat: 52.4, lng: -2.9, name: 'Barmouth' },
  distanceMeters: 60000, durationSeconds: 3600, createdAt: new Date().toISOString(),
};

test('rain on the route is said even while the rider is moving', async ({ page, context, signedIn, errors }) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 52, longitude: -2.5, accuracy: 5 });
  await page.route('**/functions/v1/place-search', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const body = JSON.parse(r.request().postData() || '{}');
    const c = (body.coordinates ?? []) as [number, number][];
    const line = c.length > 1 ? Array.from({ length: 40 }, (_, i) => [c[0][0] + ((c[1][0] - c[0][0]) * i) / 39, c[0][1] + ((c[1][1] - c[0][1]) * i) / 39]) : [];
    return r.fulfill({
      status: 200, contentType: 'application/json', headers: CORS,
      body: JSON.stringify(body.kind === 'route' ? { geometry: { type: 'LineString', coordinates: line }, distance: 60000, duration: 3600, legs: [{ distance: 60000, duration: 3600, steps: [] }] } : []),
    });
  });
  // A forecast slower than the gap between two fixes, as on a phone.
  let asked = 0;
  await page.route(/api\.open-meteo\.com/, async (r) => {
    const url = new URL(r.request().url());
    if (url.searchParams.get('hourly') !== 'precipitation') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: '{}' });
    asked++;
    await new Promise((d) => setTimeout(d, 2500));
    const hour = Math.floor(Date.now() / 3_600_000) * 3600;
    const time = Array.from({ length: 48 }, (_, i) => hour + (i - 2) * 3600);
    const one = { hourly: { time, precipitation: time.map(() => 6) } };
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(url.searchParams.get('latitude')!.split(',').map(() => one)) });
  });
  await page.addInitScript((route) => {
    localStorage.setItem('blacktop_saved_routes', JSON.stringify([route]));
    const s = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
    localStorage.setItem('blacktop-settings', JSON.stringify({ ...s, weatherRoutingEnabled: true }));
  }, ROUTE);
  await page.goto('/');
  await page.getByRole('button', { name: /open the map|open map/i }).first().click();
  await page.locator('[data-tip="map-search"] input').first().click({ timeout: 20_000 });
  await page.getByRole('button', { name: /Wet weekend Saved route/ }).click();
  let n = 0;
  const driving = setInterval(() => void context.setGeolocation({ latitude: 52 + ++n * 0.0002, longitude: -2.5 - n * 0.0002, accuracy: 5 }).catch(() => {}), 700);
  try {
    await expect(page.getByText(/Heavy rain on your route/)).toBeVisible({ timeout: 20_000 });
    expect(asked).toBeGreaterThan(0);
  } finally {
    clearInterval(driving);
  }
  await expectHealthy(page, errors);
});
