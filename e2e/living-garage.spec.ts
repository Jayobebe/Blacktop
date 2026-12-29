import { expect, expectHealthy, test } from './fixtures';

/** The living garage: rides leave dirt on the vehicle by the weather they were ridden in, and a wash takes it off. */
const DAY = 864e5;
const ride = (id: string, daysAgo: number, weather?: { wet: number; temp: number }) => {
  const at = Date.now() - daysAgo * DAY;
  return {
    id,
    bikeId: 'b1',
    startedAt: new Date(at).toISOString(),
    endedAt: new Date(at + 2 * 36e5).toISOString(),
    isConvoyRide: false,
    distance: 60,
    duration: 7200,
    averageSpeed: 30,
    maxSpeed: 55,
    maxLeanLeft: 0,
    maxLeanRight: 0,
    gpsPoints: Array.from({ length: 30 }, (_, i) => ({ lat: 53.31234 + i * 0.01, lng: -1.91234, timestamp: at + i * 240_000, speed: 30 })),
    weather,
  };
};
const seed = [
  [ride('r1', 2), ride('r2', 4, { wet: 0.8, temp: 2 }), ride('r3', 6, { wet: 0, temp: 20 })],
  { id: 'b1', name: 'Test Triple', kind: 'motorcycle', createdAt: Date.now() - 90 * DAY, photos: { hero: '/img/demo-bike.png' }, baseOdometerKm: 1000, maintenance: [] },
] as const;

for (const [name, size] of [['portrait', { width: 390, height: 844 }], ['landscape', { width: 844, height: 390 }], ['small', { width: 320, height: 568 }]] as const)
  test(`a ridden bike is dirty, and washing it cleans it: ${name}`, async ({ page, signedIn, errors }, info) => {
    void signedIn;
    await page.setViewportSize(size);
    const asked: URL[] = [];
    await page.route(/api\.open-meteo\.com/, (r) => {
      const u = new URL(r.request().url());
      if (!u.searchParams.get('start_date')) return r.abort();
      asked.push(u);
      const from = Date.parse(`${u.searchParams.get('start_date')}T00:00Z`) / 1000;
      const time = Array.from({ length: 72 }, (_, i) => from + i * 3600);
      return r.fulfill({ json: { hourly: { time, temperature_2m: time.map(() => 9), precipitation: time.map(() => 2) } } });
    });
    await page.addInitScript(([rides, bike]) => {
      if (localStorage.getItem('bt.garage.v1')) return;
      localStorage.setItem('blacktop_rides', JSON.stringify(rides));
      localStorage.setItem('bt.garage.v1', JSON.stringify({ bikes: [bike], activeBikeId: 'b1' }));
      localStorage.setItem('blacktop_page_tips', JSON.stringify({ pages: [], off: true }));
    }, seed);
    await page.goto('/garage');
    const panel = page.locator('[data-tip="garage-wash"]');
    await expect(panel).toContainText('Filthy');
    await expect(panel).toContainText('Never washed');
    // The one ride that didn't know its weather asks once, for its middle, to a tenth of a degree.
    await expect.poll(() => asked.length).toBe(1);
    expect(asked[0].searchParams.get('latitude')).toBe('53.5');
    expect(asked[0].searchParams.get('longitude')).toBe('-1.9');
    const dirt = page.locator('[data-grime]').first();
    const cover = () => dirt.evaluate((c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data.reduce((s, v, i) => (i % 4 === 3 ? s + v : s), 0));
    await expect.poll(cover).toBeGreaterThan(50_000);
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('dirty.png') });

    // Rubbed with a finger: some of it goes, with foam.
    await panel.getByRole('button', { name: 'Wash' }).click();
    const washing = page.locator('[data-grime="washing"]');
    await washing.scrollIntoViewIfNeeded();
    const box = (await washing.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.down();
    for (let i = 0; i < 8; i++) await page.mouse.move(box.x + box.width * (i % 2 ? 0.2 : 0.6), box.y + box.height * (0.3 + i * 0.08), { steps: 5 });
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('washing.png') });
    await page.mouse.up();
    // The rest hosed off.
    await page.getByRole('button', { name: 'Hose it down' }).click();
    await expect(panel).toContainText('Clean', { timeout: 15_000 });
    await expect(panel).toContainText('No rides since its wash');
    await expect(page.locator('[data-grime]')).toHaveCount(0);
    if (process.env.SHOTS) await page.screenshot({ path: info.outputPath('clean.png') });

    // And it stays clean.
    await page.reload();
    await expect(panel).toContainText('Clean');
    expect(asked.length).toBe(1);
    await expectHealthy(page, errors);
  });
