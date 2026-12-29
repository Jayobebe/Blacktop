import { test, expect, expectHealthy } from './fixtures';

/** The toolbar's rain button comes with the rain settings and never changes them; its choices last. */
test('the map toolbar has a rain button and remembers what was chosen', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  test.setTimeout(90_000);
  if (process.env.SHOTS) await page.route(/tiles\.openfreemap\.org/, (r) => r.continue());
  const setRain = (on: boolean) =>
    page.evaluate((on) => {
      const s = JSON.parse(localStorage.getItem('blacktop-settings') || '{}');
      localStorage.setItem('blacktop-settings', JSON.stringify({ ...s, weatherOverlayEnabled: on, weatherRoutingEnabled: on }));
    }, on);
  const open = async () => {
    await page.goto('/');
    await page.getByRole('button', { name: /open the map|open map/i }).first().click();
    await expect(page.locator('[data-tip="map-3d"]')).toBeVisible({ timeout: 20_000 });
  };
  const rain = page.locator('[data-tip="map-rain"]');
  await open();
  await expect(rain).toHaveCount(0);
  await setRain(true);
  await open();
  await expect(rain).toHaveAttribute('aria-pressed', 'true');
  if (process.env.SHOTS) await page.waitForTimeout(3000);
  if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('toolbar.png') });
  await rain.click();
  await page.locator('[data-tip="map-3d"]').click();
  await page.locator('[data-tip="map-satellite"]').click();
  await open();
  await expect(rain).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-tip="map-3d"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-tip="map-satellite"]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop-settings')!).weatherOverlayEnabled)).toBe(true);
  await rain.click();
  await expect(rain).toHaveAttribute('aria-pressed', 'true');
  await expectHealthy(page, errors);
});
