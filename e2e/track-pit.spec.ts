import { test, expect, expectHealthy } from './fixtures';
import { fakeRealtime, newRealtime } from './realtime';

/** The pit crew's phone, with a racer whose messages the test decides to lose. */
const gate = (lat: number) => ({ a: { lat, lng: -1.0002 }, b: { lat, lng: -0.9998 }, heading: 0 });
const track = {
  id: 't1', name: 'Pit Test Ring', createdAt: 1, lastUsedAt: 2, startFinish: gate(52), splits: [], lengthM: 1200,
  outline: [{ lat: 52, lng: -1 }, { lat: 52.003, lng: -1 }, { lat: 52.003, lng: -1.004 }, { lat: 52, lng: -1.004 }],
};
const T0 = Date.now() - 200_000;
const lap = (n: number) => ({ n, ms: 60_000 + n * 100, startT: T0 + (n - 1) * 61_000, endT: T0 + n * 61_000, sectors: [60_000 + n * 100], valid: true });

test('a lap or part of the results lost on the way to the pit crew is asked for again', async ({ page, signedIn, errors }) => {
  void signedIn;
  const server = newRealtime();
  await fakeRealtime(page, server);
  await page.addInitScript((t) => {
    localStorage.setItem('bt.tracks.v1', JSON.stringify([t]));
  }, track);
  await page.goto('/track?role=pit');
  await page.getByText('Pit Test Ring').first().click();
  const done = page.getByRole('dialog').getByRole('button').last();
  if (await done.isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Show racer QR' }).click();
  const joined = () => server.heard.map((h) => /realtime:(track:[a-f0-9]{32})/.exec(h)?.[1]).find(Boolean);
  await expect.poll(joined, { timeout: 15_000 }).toBeTruthy();
  const topic = joined()!;
  const said = (type: string) => server.heard.filter((h) => h.includes(topic) && h.includes(`"type":"${type}"`));

  const snap = (running: boolean, laps: number[]) => ({
    phase: running ? 'running' : 'idle', walk: null, riderName: 'Sam', track, laps: laps.map(lap), lapStartT: running ? Date.now() - 20_000 : null,
    currentSplits: [], now: Date.now(), running, postRace: { results: true, flyover: false, overlay: false },
  });
  server.say(topic, 'm', { type: 'state', snap: snap(true, [1]) });
  await expect(page.getByText('1:00.100').first()).toBeVisible();

  const fix = (n: number) =>
    server.say(topic, 'm', { type: 'tele', tele: { t: Date.now(), now: Date.now(), lat: 52.001, lng: -1, v: 30, lap: n, d: 100, lapStartT: Date.now() - 4000, delta: null } });
  // Fixes keep coming, as from a real phone: five seconds of quiet makes the crew's phone ask by itself.
  for (let i = 0; i < 7; i++) {
    fix(2);
    await page.waitForTimeout(800);
  }

  // Lap 2 never came: the next fix says lap 3, so the crew asks for everything.
  const before = said('hello').length;
  fix(3);
  await expect.poll(() => said('hello').length, { timeout: 4000 }).toBeGreaterThan(before);
  server.say(topic, 'm', { type: 'state', snap: snap(true, [1, 2]) });
  await expect(page.getByText('1:00.200').first()).toBeVisible();

  // The end: the first half of the results arrives, the second is lost.
  const session = JSON.stringify({
    id: 's1', trackId: 't1', trackName: 'Pit Test Ring', riderName: 'Sam', startedAt: T0, endedAt: T0 + 122_000, splitsCount: 0, laps: [lap(1), lap(2)],
    samples: Array.from({ length: 60 }, (_, i) => ({ t: T0 + i * 2000, lat: 52 + (i % 30) / 10_000, lng: -1, v: 30, lap: 1 + Math.floor(i / 31), d: i * 20 })),
  });
  const half = Math.ceil(session.length / 2);
  const part = (i: number) => server.say(topic, 'm', { type: 'session', id: 's1', part: i, parts: 2, data: i ? session.slice(half) : session.slice(0, half) });
  server.say(topic, 'm', { type: 'state', snap: snap(false, [1, 2]) });
  part(0);
  await expect.poll(() => said('sessionAsk').at(-1) ?? '', { timeout: 10_000 }).toContain('"have":[0]');
  part(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('bt.track_sessions.v1') ?? ''), { timeout: 5000 }).toContain('Pit Test Ring');
  // Sent twice over, it's kept once and not asked for again.
  const asks = said('sessionAsk').length;
  part(0);
  part(1);
  await page.waitForTimeout(4500);
  expect(said('sessionAsk').length).toBe(asks);
  expect(await page.evaluate(() => (JSON.parse(localStorage.getItem('bt.track_sessions.v1') || '[]') as unknown[]).length)).toBe(1);
  await expectHealthy(page, errors);
});
