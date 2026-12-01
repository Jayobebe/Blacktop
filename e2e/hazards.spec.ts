import { createHash } from 'node:crypto';
import { test, expect, expectHealthy } from './fixtures';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };

test('a hazard report carries a key hash, and only the key takes it back', async ({ page, context, signedIn, errors }) => {
  void signedIn;
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 53.74, longitude: -2.95, accuracy: 5 });
  const calls: Array<{ fn: string; body: Record<string, string> }> = [];
  await page.route(/\/rest\/v1\/rpc\/(report_hazard|remove_my_hazard|hazards_in_bbox)/, (r) => {
    const fn = r.request().url().split('/rpc/')[1];
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 200, headers: CORS, body: '{}' });
    const body = JSON.parse(r.request().postData() || '{}') as Record<string, string>;
    if (fn !== 'hazards_in_bbox') calls.push({ fn, body });
    return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify(fn === 'report_hazard' ? body._id : fn === 'hazards_in_bbox' ? [] : null) });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /open the map|open map/i }).first().click();
  await page.getByRole('button', { name: 'Report a hazard' }).first().click({ timeout: 30_000 });
  await page.getByText('Road surface').click();
  // Until the first GPS fix it only says there isn't one yet (and the app ignores old ones, as this one is by now on a slow machine).
  await expect(async () => {
    await context.setGeolocation({ latitude: 53.74, longitude: -2.95 + Math.random() * 1e-5, accuracy: 5 });
    if (!calls.length) await page.getByText('Pothole', { exact: true }).click({ timeout: 1000 });
    await expect.poll(() => calls.length, { timeout: 2000 }).toBe(1);
  }).toPass({ timeout: 20_000 });
  const { _id, _key } = calls[0].body;
  expect(_key).toMatch(/^[0-9a-f]{64}$/);
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_my_hazards') || '{}'));
  const key = kept[_id].k as string;
  expect(createHash('sha256').update(key).digest('hex')).toBe(_key);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => calls.length).toBe(2);
  expect(calls[1]).toEqual({ fn: 'remove_my_hazard', body: { _id, _key: key } });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('blacktop_my_hazards'))).toBeNull();
  await expectHealthy(page, errors);
});
