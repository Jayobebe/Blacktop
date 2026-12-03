import { test, expect, expectHealthy } from './fixtures';

/**
 * Stats as instruments, on the demo account's rides: the odometer and the
 * other cards are there, and a card turns over to its fact and its way through.
 */
test.describe('Stats', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('blacktop_demo_mode', '1');
      } catch {
        /* the test will say so */
      }
    });
  });

  test('every figure is an instrument that turns over', async ({ page, signedIn, errors }) => {
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    await page.goto('/stats');
    const distance = page.getByRole('button', { name: 'Distance', exact: true });
    await expect(distance).toBeVisible({ timeout: 30_000 });
    for (const name of ['Time on the road', 'Last six months', 'Weeks in a row', 'Climbing', 'Top speed']) {
      await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
    }
    // Each instrument arrives the first time it's on screen: pass them all by.
    for (const card of await page.locator('[data-tip="stats-totals"] > [role="button"]').all()) {
      await card.scrollIntoViewIfNeeded();
      await page.waitForTimeout(150);
    }
    await page.waitForTimeout(1000);
    if (shot) await page.screenshot({ path: `${shot}/stats-1.png`, fullPage: true });

    await distance.click();
    await expect(distance).toHaveAttribute('aria-pressed', 'true');
    await expect(distance.getByText(/round the world/)).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/stats-2.png` });
    await distance.click();

    // The smallest phone: nothing pokes out sideways.
    await page.setViewportSize({ width: 320, height: 568 });
    await page.waitForTimeout(400);
    const wide = await page.evaluate(() => [...document.querySelectorAll('[data-tip="stats-totals"] *')].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1).length);
    expect(wide).toBe(0);
    if (shot) await page.screenshot({ path: `${shot}/stats-320.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await distance.click();
    await distance.getByRole('button', { name: 'Ride history' }).click();
    await expect(page).toHaveURL(/\/history/);
    await expectHealthy(page, errors);
  });

  test('Wrapped plays the same instruments', async ({ page, signedIn, errors }) => {
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    await page.goto('/wrapped/all');
    await expect(page.getByRole('region', { name: 'All time' })).toBeVisible({ timeout: 30_000 });
    // Distance: the odometer, read by its hidden figure.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByText('Distance', { exact: true })).toBeVisible();
    await expect(page.getByText(/^\d{3,5}\.\d mi$/).first()).toBeAttached();
    for (let i = 0; i < 6; i++) {
      await page.waitForTimeout(1100);
      if (shot) await page.screenshot({ path: `${shot}/wrapped-${i}.png` });
      await page.keyboard.press('ArrowRight');
    }
    await expectHealthy(page, errors);
  });
});
