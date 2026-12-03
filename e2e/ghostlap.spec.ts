import { test, expect, expectHealthy } from './fixtures';

/** Ghost Lap: pick a library circuit and a machine, race it, and a lap gets going without an error. */
test('Ghost Lap races a library circuit', async ({ page, signedIn, errors }) => {
  void signedIn;
  const shot = process.env.E2E_SHOTS;
  await page.goto('/arcade/ghost-lap');
  const search = page.getByPlaceholder('Search circuits and kart tracks');
  await expect(search).toBeVisible({ timeout: 30_000 });
  await search.fill('brands');
  await page.getByRole('button', { name: /Brands Hatch/ }).first().click();
  if (shot) await page.screenshot({ path: `${shot}/ghost-setup.png` });
  await page.getByRole('button', { name: /^Race / }).click();
  await expect(page.getByRole('button', { name: 'Brake' })).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(4500);
  if (shot) await page.screenshot({ path: `${shot}/ghost-race-1.png` });
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowRight');
  if (shot) await page.screenshot({ path: `${shot}/ghost-race-2.png` });
  await expect(page.getByText(/Lap 1 of 3/)).toBeVisible();
  await expectHealthy(page, errors);
});
