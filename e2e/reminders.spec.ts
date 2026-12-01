import { test, expect } from './fixtures';

test('a reminder says what the phone kept, not what the server sent', async ({ page, context, signedIn }) => {
  void signedIn;
  await context.grantPermissions(['notifications']);
  await page.goto('/whats-new');
  const cdp = await context.newCDPSession(page);
  const registrations: { registrationId: string; scopeURL: string }[] = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', (e) => registrations.push(...e.registrations));
  await cdp.send('ServiceWorker.enable');
  await page.evaluate(async () => {
    await navigator.serviceWorker.register('/push-sw.js');
    await navigator.serviceWorker.ready;
    await new Promise<void>((resolve) => {
      const req = indexedDB.open('blacktop-reminders', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('texts', { keyPath: 'tag' });
      req.onsuccess = () => {
        const tx = req.result.transaction('texts', 'readwrite');
        tx.objectStore('texts').put({ tag: 'reminder-abc', kind: 'calendar', title: 'Street Triple', body: 'MOT runs out in 7 days', url: '/garage?tab=checks&bike=b1' });
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
      };
    });
  });
  await expect.poll(() => registrations.length).toBeGreaterThan(0);
  const push = (tag: string) =>
    cdp.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(page.url()).origin,
      registrationId: registrations[0].registrationId,
      data: JSON.stringify({ title: 'Blacktop reminder', body: 'Open Blacktop to see it.', tag, url: '/calendar' }),
    });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => `${n.title} | ${n.body} | ${n.data.url}`));
  await push('reminder-abc');
  await expect.poll(shown).toContain('Street Triple | MOT runs out in 7 days | /garage?tab=checks&bike=b1');
  // One this phone knows nothing of (another device's): the plain line.
  await push('reminder-zzz');
  await expect.poll(shown).toContain('Blacktop reminder | Open Blacktop to see it. | /calendar');
});
