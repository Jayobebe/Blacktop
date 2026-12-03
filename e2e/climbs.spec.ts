import { test, expect, expectHealthy } from './fixtures';

/**
 * Climbs on a ride's receipt: a demo ride carries made-up heights, so its page
 * prints Max elevation and draws the ink profile behind the photo. And the
 * Climbs switch in Settings → Navigation. (The tiles themselves are off the
 * machine; `npm run climbs:check` covers finding climbs.)
 */
test.describe('Climbs', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('blacktop_demo_mode', '1');
      } catch {
        /* the test will say so */
      }
    });
  });

  test("a ride's receipt has its heights", async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.goto('/ride/demo-ride-01');
    await expect(page.getByText('Max elevation')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-tip="ride-heights"] svg path').first()).toBeAttached();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/climbs-receipt.png`, fullPage: true });
    await expectHealthy(page, errors);
  });

  test('Settings has the Climbs switch', async ({ page, signedIn, errors }) => {
    void signedIn;
    await page.goto('/settings');
    await page.getByRole('button', { name: /^navigation/i }).first().click({ timeout: 30_000 });
    // Route settings show with Blacktop as the maps app.
    await page.getByRole('button', { name: 'Blacktop Maps', exact: true }).click();
    const row = page.locator('[data-tip="settings-climbs"]');
    await expect(row).toBeVisible();
    const sw = row.getByRole('switch');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(sw).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('blacktop-settings') || '{}').climbWarnings)).toBe(false);
    await expectHealthy(page, errors);
  });
});
