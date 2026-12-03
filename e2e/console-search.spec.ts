import { test, expect, expectHealthy } from './fixtures';

/**
 * Blacktop Console's search reaches everything: games, the Speed Shop, every
 * setting (opening Settings at it), a vehicle's manual jobs, by words in any order.
 */
test.describe('Console search', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('blacktop_demo_mode', '1');
      } catch {
        /* the test will say so */
      }
    });
  });

  test('finds games, shops, settings and manual jobs', async ({ page, signedIn, errors }) => {
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    await page.goto('/');
    await page.evaluate(() => window.history.replaceState({ usr: { deck: 'console' }, key: 'e2e', idx: 0 }, ''));
    await page.reload();
    const search = page.getByPlaceholder('Search Blacktop');
    await expect(search).toBeVisible({ timeout: 30_000 });

    const results = page.locator('ul').filter({ has: page.getByText(/Search the map for/) });
    for (const [q, want] of [
      ['petrol', 'Petrol Head'],
      ['hit heavy', 'Hit Heavy'],
      ['gridlock', 'Gridlock'],
      ['speedshop', 'Speedshop'],
      ['limit speed', 'Use the speed limit'],
      ['medical', 'Medical ID'],
      ['chain', /chain/i],
    ] as const) {
      await search.fill(q);
      await expect(results.getByText(want).first()).toBeVisible();
    }
    if (shot) await page.screenshot({ path: `${shot}/console-search.png` });

    // A setting opens Settings at its section.
    await search.fill('medical');
    await results.getByText('Medical ID', { exact: true }).first().click();
    await expect(page).toHaveURL(/\/settings\?section=/);
    await expect(page.getByText('Medical ID').first()).toBeVisible({ timeout: 15_000 });
    await expectHealthy(page, errors);
  });
});
