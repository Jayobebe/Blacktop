import { test, expect, expectHealthy } from './fixtures';

/**
 * The Garage's Manuals on the demo bike: the cover says something's due, a due
 * service in Maintenance opens the manual at its job, and adding a service
 * from the manual comes back to the add dialog linked to its page.
 */
test.describe('Manuals', () => {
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

  test('the manual opens, flicks to a service and adds one', async ({ page, signedIn, errors }) => {
    void signedIn;
    const shot = process.env.E2E_SHOTS;
    await page.goto('/garage?tab=maint');

    // The cover, flagged: the demo bike's chain lube is overdue.
    const cover = page.getByRole('button', { name: /manual: something in it is due/i });
    await expect(cover).toBeVisible({ timeout: 30_000 });
    if (shot) await page.screenshot({ path: `${shot}/1-maint-tab.png` });

    await cover.click();
    await expect(page.getByText('Specifications').first()).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/2-contents.png`, fullPage: true });

    // A job page.
    await page.getByRole('button', { name: /chain clean and lube/i }).first().click();
    await expect(page.getByText("You'll need")).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/3-job.png`, fullPage: true });

    await page.getByRole('button', { name: /back to garage/i }).click();

    // A service row in Maintenance opens the manual at its job.
    await page.getByRole('button', { name: /in the manual$/i }).first().click();
    await expect(page.getByText("You'll need")).toBeVisible({ timeout: 10_000 });
    if (shot) await page.screenshot({ path: `${shot}/4-flicked.png` });
    await page.getByRole('button', { name: /back to garage/i }).click();

    // Adding from the manual.
    await page.getByRole('button', { name: /^add$/i }).first().click();
    await page.getByRole('button', { name: /pick from the manual/i }).click();
    await page.getByRole('button', { name: /tyre pressures and tread/i }).first().click();
    await page.getByRole('button', { name: /track this in maintenance/i }).click();
    await expect(page.getByText('Linked to its page in the manual')).toBeVisible();
    if (shot) await page.screenshot({ path: `${shot}/5-prefilled.png` });

    await expectHealthy(page, errors);
  });
});
