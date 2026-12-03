import { test, expect, expectHealthy } from './fixtures';

/**
 * Android can drop the app while the phone's camera is up for a Binder photo.
 * Started again within a few minutes, it goes back to the Binder, open without
 * the pattern, with the document being added in its sheet as it was left.
 */
test('back in the Binder, document open, after the phone dropped the app for the camera', async ({ page, signedIn, errors }) => {
  void signedIn;
  await page.addInitScript(() => {
    if (sessionStorage.getItem('e2e-once')) return;
    sessionStorage.setItem('e2e-once', '1');
    localStorage.setItem('blacktop_picker_return', JSON.stringify({ kind: 'binder', path: '/binder', until: Date.now() + 60_000 }));
    localStorage.setItem(
      'blacktop_binder_draft',
      JSON.stringify({ draft: { id: 'doc-e2e', owner: 'you', kind: 'licence', ref: 'MORGA753116SM9IJ', photos: [], addedAt: Date.now() }, added: [], editing: false }),
    );
  });
  await page.goto('/');
  await expect(page).toHaveURL(/\/binder$/, { timeout: 30_000 });
  // The document's sheet, as it was: the licence number typed in.
  await expect(page.getByRole('dialog')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('dialog').locator('input[value="MORGA753116SM9IJ"]')).toBeVisible();
  // No pattern asked for.
  await expect(page.getByText('Draw your unlock pattern')).toHaveCount(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/binder-return.png` });
  await expectHealthy(page, errors);
});

test('without that, the Binder starts shut', async ({ page, signedIn, errors }) => {
  void signedIn;
  await page.goto('/binder');
  await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
  await expectHealthy(page, errors);
});
