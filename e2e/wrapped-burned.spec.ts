import { test, expect, expectHealthy } from './fixtures';

/**
 * Wrapped's all time counts every ride History counts: the rides on the phone,
 * the ones Burn trips cleared with their logbook lines, and the ones cleared
 * before lines were kept, which are only in the running totals (2026-12-03: a
 * rider with 32 rides saw 10).
 */
test('Wrapped all time counts every ride History does', async ({ page, signedIn, errors }) => {
  void signedIn;
  await page.addInitScript(() => {
    const ride = (id: string, at: string, mi: number, top: number) => ({
      id, startedAt: at, endedAt: at, isConvoyRide: false, distance: mi, duration: 3600, averageSpeed: mi,
      maxSpeed: top, maxLeanLeft: 0, maxLeanRight: 0, gpsPoints: [], leanSamples: [],
    });
    const now = Date.now();
    const day = (n: number) => new Date(now - n * 86_400_000).toISOString();
    localStorage.setItem('blacktop_rides', JSON.stringify([ride('k1', day(1), 20, 50), ride('k2', day(2), 30, 55), ride('k3', day(3), 10, 0)]));
    localStorage.setItem('blacktop_burned_log_rides', JSON.stringify({ _none: [ride('b1', day(40), 40, 60)] }));
    const agg = { rides: 6, convoyRides: 1, distance: 400, duration: 6 * 3600, maxSpeed: 112, maxGForce: 0, maxLeanLeft: 0, maxLeanRight: 0, longestRide: 120, badges: { speedDemon: 0, journeyman: 0, fallback: 0 } };
    localStorage.setItem('blacktop_burned_ride_totals', JSON.stringify({ _none: agg }));
  });
  await page.goto('/wrapped/all');
  await expect(page.getByRole('region', { name: 'All time' })).toBeVisible({ timeout: 30_000 });
  // 3 kept + 6 cleared (one with its line, five only in the totals).
  await expect(page.getByText('9 rides', { exact: true })).toBeVisible();
  await expectHealthy(page, errors);
});
