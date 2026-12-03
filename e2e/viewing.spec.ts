import { test, expect, expectHealthy } from './fixtures';

/**
 * Viewing notes on the demo viewing: its clipboard in the Garage, the official
 * record with the mileage that went down, and a check marked on the walk-round.
 */
test.describe('Viewing notes', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('blacktop_demo_mode', '1');
        localStorage.setItem('blacktop_country', JSON.stringify({ here: 'GB', home: 'GB', lat: 52, lng: -2.5 }));
      } catch {
        /* the test will say so */
      }
    });
  });

  test('the clipboard opens on the record and the walk-round', async ({ page, signedIn, errors }) => {
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    await page.goto('/garage?viewing=demo-viewing');

    const cover = page.getByRole('button', { name: /open the viewing notes for triumph street triple/i });
    await expect(cover).toBeVisible({ timeout: 30_000 });
    if (shot) await page.screenshot({ path: `${shot}/v1-garage.png` });

    await cover.click();
    await expect(page.getByRole('button', { name: /^close$/i })).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/v2-vehicle.png`, fullPage: true });

    // The record: the demo's mileage went down between tests.
    await page.getByRole('tab', { name: 'Record' }).click();
    await expect(page.getByText('Mileage went down').first()).toBeVisible({ timeout: 10_000 });
    if (shot) await page.screenshot({ path: `${shot}/v3-record.png`, fullPage: true });

    // The walk-round: last test's notes first, then mark a check.
    await page.getByRole('tab', { name: 'Walk-round' }).click();
    await expect(page.getByText('From its last test: look at these first')).toBeVisible();
    const tyres = page.getByRole('radiogroup', { name: 'Tyres' });
    await tyres.getByRole('radio', { name: 'OK' }).click();
    await expect(tyres.getByRole('radio', { name: 'OK' })).toHaveAttribute('aria-checked', 'true');
    if (shot) await page.screenshot({ path: `${shot}/v4-walk.png`, fullPage: true });

    await page.getByRole('tab', { name: 'Paperwork' }).click();
    await page.getByRole('tab', { name: 'Costs' }).click();
    if (shot) await page.screenshot({ path: `${shot}/v5-costs.png`, fullPage: true });

    await page.getByRole('button', { name: /^close$/i }).click();
    await expect(cover).toBeVisible();
    await expectHealthy(page, errors);
  });
});
