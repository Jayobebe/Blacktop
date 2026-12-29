import { readFileSync } from 'node:fs';
import { test, expect, expectHealthy } from './fixtures';

/** Learning a circuit: its pace note cards round a lap, and the test of what comes next. */
const INDY = JSON.parse(readFileSync('public/circuits/index.json', 'utf8')).circuits.find((c: { name: string }) => c.name === 'Brands Hatch Indy').id as number;
const LOOP: { lat: number; lng: number }[] = JSON.parse(readFileSync(`public/circuits/${INDY}.json`, 'utf8')).loop.map(([lat, lng]: [number, number]) => ({ lat, lng }));
const gate = { a: { lat: LOOP[0].lat - 0.0001, lng: LOOP[0].lng }, b: { lat: LOOP[0].lat + 0.0001, lng: LOOP[0].lng } };
const track = { id: 'indy', name: 'Brands Hatch Indy', source: 'library', osmId: INDY, createdAt: 1, lastUsedAt: 2, startFinish: gate, splits: [], outline: LOOP };
/** One lap at 24 m/s, 18 through the slow half, a fix a second. */
const T0 = 1_760_000_000_000;
const samples = Array.from({ length: 80 }, (_, i) => ({ t: T0 + i * 1000, ...LOOP[Math.floor((i / 80) * LOOP.length)], v: i > 30 && i < 60 ? 18 : 24, lap: 1, d: i * 24 }));
const session = {
  id: 's1', trackId: 'indy', trackName: 'Brands Hatch Indy', startedAt: T0, endedAt: T0 + 80_000, splitsCount: 0, riderName: 'Sam', samples,
  laps: [{ n: 1, startT: T0, endT: T0 + 80_000, ms: 80_000, sectors: [80_000], valid: true, lowConfidence: false, maxSpeed: 24, distance: 1920 }],
};
const SHOTS = !!process.env.SHOTS;

test('a circuit is learnt from its cards and then tested', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  await page.addInitScript(([t, s]) => {
    if (localStorage.getItem('bt.tracks.v1')) return;
    localStorage.setItem('bt.tracks.v1', JSON.stringify([t]));
    localStorage.setItem('bt.track_sessions.v1', JSON.stringify([s]));
  }, [track, session] as const);
  const shot = async (name: string) => {
    if (SHOTS) await page.screenshot({ path: info.outputPath(`${name}.png`) });
  };
  await page.goto('/track');
  await page.getByRole('button', { name: 'Select Brands Hatch Indy' }).first().click();
  await page.getByRole('button', { name: 'Learn the track' }).click();
  await expect(page).toHaveURL(/\/track\/learn\?track=indy/);
  const card = page.locator('.note-slot[role="group"]');
  await expect(card).toBeVisible();
  await expect(page.getByText(/^Your best lap: \d+ mph at the slowest here$/)).toBeVisible();

  // The next corner's card, by its button and by throwing the top one away.
  const first = await card.getAttribute('aria-label');
  await expect(page.getByText('Corner 1', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Next corner' }).click();
  await expect(page.getByText('Corner 2', { exact: true })).toBeVisible();
  await shot('cards');
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 160, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText('Corner 3', { exact: true })).toBeVisible();
  // Back over the start line and round to the first again.
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Previous corner' }).click();
  await page.getByRole('button', { name: 'Next corner' }).click();
  await expect(card).toHaveAttribute('aria-label', first!);

  // Played, the lap goes by itself: a corner passes with nobody touching it.
  await page.getByRole('button', { name: 'Lap speed: 1×' }).click();
  await page.getByRole('button', { name: 'Play a lap' }).click();
  await expect(card).not.toHaveAttribute('aria-label', first!, { timeout: 20_000 });
  await shot('playing');
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.getByRole('button', { name: "Play at my best lap's pace" }).click();
  await expect(page.getByText("Playing at your best lap's pace")).toBeVisible();

  // The test: every question answered (the first one always, right or wrong), and the score is kept.
  await page.getByRole('tab', { name: 'Test me' }).click();
  await expect(page.getByText("Over the start line. What's first?")).toBeVisible();
  const answers = page.locator('button[aria-disabled]');
  for (let i = 0; i < 20 && !(await page.getByRole('button', { name: 'Go again' }).isVisible()); i++) {
    const open = page.locator('button[aria-disabled="false"]');
    await expect(open.first().or(page.getByRole('button', { name: 'Go again' }))).toBeVisible({ timeout: 6000 });
    if (!(await open.count())) break;
    if (i === 1) await shot('test');
    // The first card's call is known from before: the right answer is told from the wrong ones.
    await (i ? open.first() : answers.filter({ hasText: new RegExp(`^${first}$`) })).click();
    if (i === 1) await shot('answered');
    if (!i) await expect(page.locator('button.text-emerald-400')).toHaveText(first!);
  }
  await expect(page.getByRole('button', { name: 'Go again' })).toBeVisible();
  await shot('score');
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('blacktop_circuits_learnt')!));
  const { best, of } = kept[`osm:${INDY}`];
  expect(best).toBeGreaterThan(0);
  await page.goBack();
  await expect(page.getByRole('button', { name: `Learn the track ${best} of ${of}` })).toBeVisible();
  await expectHealthy(page, errors);
});

test('a circuit from the library is learnt without saving it', async ({ page, signedIn, errors }, info) => {
  void signedIn;
  await page.setViewportSize({ width: 740, height: 360 });
  await page.goto('/track');
  await page.getByRole('textbox', { name: 'Search tracks' }).fill('brands hatch indy');
  await page.getByRole('button', { name: /Brands Hatch.*layouts/ }).click();
  await page.getByRole('button', { name: 'Learn Indy' }).click();
  await expect(page.getByText('Corner 1', { exact: true })).toBeVisible();
  const pad = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
  expect(pad).toBeLessThanOrEqual(1);
  if (SHOTS) await page.screenshot({ path: info.outputPath('landscape.png') });
  await page.getByRole('tab', { name: 'Test me' }).click();
  await expect(page.locator('button[aria-disabled]')).toHaveCount(3);
  if (SHOTS) await page.screenshot({ path: info.outputPath('landscape-test.png') });
  await expectHealthy(page, errors);
});
