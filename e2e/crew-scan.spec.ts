import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QRCodeSVG } from 'qrcode.react';
import { test, expect, expectHealthy } from './fixtures';

/**
 * A mate's crew QR, drawn exactly as Blacktop World draws it, held up to Join crew's scanner
 * through a made-up camera: the crew is joined, and the rider is on its board at once.
 */
const CODE = 'K7MPQ2XA';
const raw = renderToStaticMarkup(createElement(QRCodeSVG, { value: `blacktop:crew:${CODE}`, size: 190 }));
const svg = raw.includes('xmlns=') ? raw : raw.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');

test('a crew QR scanned in Join crew joins the crew', async ({ page, signedIn, errors }) => {
  void signedIn;
  await page.addInitScript((svgText) => {
    // Blacktop World on, as for anyone reaching Join crew from the globe.
    localStorage.setItem('blacktop-settings', JSON.stringify({ ...JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}'), blacktopWorldEnabled: true }));
    // The camera: a white sheet with the QR on it, as the phone would see the other screen.
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
    const draw = () => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 640, 480);
      if (img.complete) ctx.drawImage(img, 170, 90, 300, 300);
    };
    // A timer, not frames: a page the browser thinks is hidden draws no frames.
    setInterval(draw, 66);
    draw();
    const devices = navigator.mediaDevices;
    devices.getUserMedia = async () => canvas.captureStream(15);
    devices.enumerateDevices = async () => [{ deviceId: 'cam', kind: 'videoinput', label: 'Back camera', groupId: 'g', toJSON() { return this; } } as MediaDeviceInfo];
  }, svg);
  await page.goto('/crew/join');
  // Joining puts the rider on the crew's board straight away, with no rides yet.
  const published = page.waitForRequest((r) => r.url().includes('/rest/v1/crew_scores') && r.method() === 'POST' && (r.postData() ?? '').includes(CODE), { timeout: 20_000 });
  await page.getByRole('button', { name: /scan crew qr/i }).click();
  await expect(page).toHaveURL(/\/crew\/convoys/, { timeout: 20_000 });
  const crews = await page.evaluate(() => localStorage.getItem('blacktop_crews'));
  expect(crews).toContain(CODE);
  await published;
  await expectHealthy(page, errors);
});
