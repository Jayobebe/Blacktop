/**
 * A sale pack as a printable brochure: A4 pages drawn on a canvas (so every
 * language's lettering comes out as the phone draws it) and wrapped in a small
 * PDF of one JPEG a page, with the QR and the link on the first page and a
 * link over them. Made on the phone from the pack as buyers see it; nothing
 * is sent anywhere.
 */
import { tr } from '@/lib/i18n';
import { costName, moneyText, partName } from '@/features/garage/lib/ledger';
import { kindInfo } from '@/features/binder/lib/kinds';
import { officialCheckUrl, registerName, storyLine, type SalePackData } from './pack';

// A4 at 150 dots an inch.
const W = 1240;
const H = 1754;
/** The page's margin, the same on all four sides. */
const M = 100;
const PT_W = 595.28;
const PT_H = 841.89;
const INK = '#1d1712';
const MUTED = '#6d6259';
const PAPER = '#fbf7ee';
const RULE = '#d9cfbf';
const FONT = 'Inter, "Segoe UI", system-ui, -apple-system, "Noto Sans", sans-serif';
const KM_PER_MI = 1.609344;

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => ok(null);
    img.src = src;
  });
}

/** Lines that fit `maxW`, broken at spaces, and between characters where a word won't fit (Chinese, Japanese). */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    let line = '';
    const push = (piece: string, sep: string) => {
      const next = line ? line + sep + piece : piece;
      if (ctx.measureText(next).width <= maxW) {
        line = next;
        return;
      }
      if (line) out.push(line);
      line = '';
      if (ctx.measureText(piece).width <= maxW) {
        line = piece;
        return;
      }
      for (const ch of [...piece]) {
        if (ctx.measureText(line + ch).width > maxW && line) {
          out.push(line);
          line = '';
        }
        line += ch;
      }
    };
    for (const w of para.split(' ')) push(w, ' ');
    if (line) out.push(line);
  }
  return out;
}

/** Draws `img` filling the box, cropped to it (or whole inside it with `contain`). */
function drawImage(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number, contain = false) {
  const r = img.width / img.height;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 18);
  ctx.clip();
  if (contain) {
    ctx.fillStyle = '#1a1714';
    ctx.fillRect(x, y, w, h);
    ctx.imageSmoothingEnabled = false;
    const s = Math.min(w / img.width, h / img.height) * 0.9;
    ctx.drawImage(img, x + (w - img.width * s) / 2, y + (h - img.height * s) / 2, img.width * s, img.height * s);
  } else {
    let sw = img.width;
    let sh = img.height;
    if (r > w / h) sw = img.height * (w / h);
    else sh = img.width / (w / h);
    ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
  }
  ctx.restore();
}

interface Page {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function newPage(): Page {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'alphabetic';
  return { canvas, ctx };
}

function footer(p: Page, n: number) {
  const { ctx } = p;
  ctx.fillStyle = MUTED;
  ctx.font = `500 22px ${FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText(tr("Shared with Blacktop"), M, H - M);
  ctx.textAlign = 'right';
  ctx.fillText(String(n), W - M, H - M);
  ctx.textAlign = 'left';
}

export interface BrochureResult {
  blob: Blob;
  pages: number;
}

/** The brochure for a pack, as a PDF. `qr` is the QR code drawn already (a canvas or a data URL). */
export async function makeBrochure(d: SalePackData, url: string, qr: HTMLCanvasElement | null): Promise<BrochureResult> {
  try {
    await document.fonts?.ready;
  } catch {
    /* draw with what's there */
  }
  const dist = (km: number) => (d.unit === 'km' ? tr("{0} km", [Math.round(km).toLocaleString()]) : tr("{0} mi", [Math.round(km / KM_PER_MI).toLocaleString()]));
  const pages: Page[] = [];
  let p = newPage();
  pages.push(p);
  let { ctx } = p;
  const textW = W - M * 2;

  // ── Page one: the vehicle ──
  // First line's capitals start on the top margin, as the footer sits on the bottom one.
  let y = M + 20;
  ctx.fillStyle = '#b4532a';
  ctx.font = `800 26px ${FONT}`;
  ctx.fillText(tr("For sale").toUpperCase(), M, y);
  y += 70;
  ctx.fillStyle = INK;
  ctx.font = `900 68px ${FONT}`;
  for (const line of wrap(ctx, d.title, textW).slice(0, 2)) {
    ctx.fillText(line, M, y);
    y += 76;
  }
  const sub = [d.year, d.makeModel].filter(Boolean).join(' · ');
  if (sub) {
    ctx.fillStyle = MUTED;
    ctx.font = `500 32px ${FONT}`;
    ctx.fillText(sub, M, y - 10);
    y += 40;
  }
  if (d.price) {
    const price = moneyText(d.price.amount, d.price.currency, d.price.amount % 1 ? 2 : 0);
    ctx.font = `900 46px ${FONT}`;
    const pw = ctx.measureText(price).width + 48;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(M, y, pw, 76, 16);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.fillText(price, M + 24, y + 54);
    y += 106;
  } else y += 16;

  // The bottom band: the seller's words on the left, the QR and the link on the right.
  const qrSize = 250;
  const bandBottom = H - M - 60;
  const qrX = W - M - qrSize;
  const qrY = bandBottom - 64 - qrSize;
  const bandTop = qrY - 60;

  const facts = [
    d.odometerKm != null && [tr("Odometer"), dist(d.odometerKm)],
    d.ownedSince && [tr("With the seller since"), monthYear(d.ownedSince)],
    d.keepers && [tr("Keepers in its logbook"), String(d.keepers)],
    d.loggedKm != null && d.loggedKm > 0 && [tr("Logged in Blacktop"), dist(d.loggedKm)],
  ].filter(Boolean) as Array<[string, string]>;
  const factsH = Math.ceil(facts.length / 2) * 100;

  // Photos: one big, up to three under it, as big as the room above the facts allows.
  const shots = (await Promise.all([...d.photos, ...(d.picture ? [d.picture] : [])].map(loadImage))).filter(Boolean) as HTMLImageElement[];
  const pictureLast = d.picture ? shots[shots.length - 1] : null;
  if (shots.length) {
    const rest = shots.slice(1, 4);
    const thumbH = rest.length ? 200 : 0;
    const room = bandTop - 30 - factsH - y - (rest.length ? thumbH + 18 : 0) - 24;
    const heroH = Math.max(240, Math.min(640, room));
    const hero = shots[0];
    drawImage(ctx, hero, M, y, textW, heroH, hero === pictureLast);
    y += heroH + 18;
    if (rest.length) {
      const gap = 18;
      const tw = (textW - gap * (rest.length - 1)) / rest.length;
      rest.forEach((img, i) => drawImage(ctx, img, M + i * (tw + gap), y, tw, thumbH, img === pictureLast));
      y += thumbH + 24;
    } else y += 6;
  }

  // The facts, two to a row.
  const colW = (textW - 24) / 2;
  facts.forEach(([label, value], i) => {
    const x = M + (i % 2) * (colW + 24);
    const fy = y + Math.floor(i / 2) * 100;
    ctx.strokeStyle = RULE;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, fy, colW, 86, 14);
    ctx.stroke();
    ctx.fillStyle = MUTED;
    ctx.font = `500 22px ${FONT}`;
    ctx.fillText(wrap(ctx, label, colW - 36)[0] ?? '', x + 18, fy + 32);
    ctx.fillStyle = INK;
    ctx.font = `800 32px ${FONT}`;
    ctx.fillText(value, x + 18, fy + 70);
  });
  y += factsH;
  const top = Math.max(bandTop, y + 20);

  if (qr) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(qrX - 10, qrY - 10, qrSize + 20, qrSize + 20);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, qrX, qrY, qrSize, qrSize);
    ctx.imageSmoothingEnabled = true;
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = MUTED;
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText(tr("Scan for its full history"), W - M, qrY - 24);
  // The link in two lines: the address, then the page's own id.
  const cut = url.lastIndexOf('/') + 1;
  ctx.fillStyle = INK;
  ctx.font = `600 19px ${FONT}`;
  ctx.fillText(url.slice(0, cut).replace(/^https?:\/\//, ''), W - M, qrY + qrSize + 36);
  ctx.fillText(url.slice(cut), W - M, qrY + qrSize + 60);
  ctx.textAlign = 'left';

  if (d.description) {
    const boxW = qrX - M - 50;
    ctx.font = `800 22px ${FONT}`;
    ctx.fillStyle = MUTED;
    ctx.fillText(tr("From the seller").toUpperCase(), M, top + 24);
    ctx.font = `400 27px ${FONT}`;
    ctx.fillStyle = INK;
    const room = Math.max(1, Math.floor((bandBottom - (top + 66)) / 38) + 1);
    let lines = wrap(ctx, d.description, boxW);
    if (lines.length > room) lines = [...lines.slice(0, room - 1), `${lines[room - 1]}…`];
    lines.forEach((l, i) => ctx.fillText(l, M, top + 66 + i * 38));
  }
  footer(p, 1);
  const link = { x: qrX - 10, y: qrY - 10, w: qrSize + 20, h: qrSize + 20 + 60 };

  // ── The record, flowing onto as many pages as it needs ──
  const sections: Array<{ title: string; rows: Array<{ left: string; sub?: string; right?: string; tone?: string }> }> = [];
  if (d.services?.length)
    sections.push({
      title: tr("Service history"),
      rows: d.services.map((s) => ({
        left: s.name,
        sub: [s.lastAt ? tr("Last done {0}", [day(s.lastAt)]) : null, s.lastKm != null ? tr("at {0}", [dist(s.lastKm)]) : null].filter(Boolean).join(' '),
        right: s.tone === 'over' ? tr("Due now") : s.tone === 'warn' ? tr("Due soon") : tr("Up to date"),
        tone: s.tone,
      })),
    });
  if (d.jobs?.length) sections.push({ title: tr("Job records"), rows: d.jobs.map((j) => ({ left: j.title, sub: day(j.at), right: dist(j.km) })) });
  if (d.parts?.length)
    sections.push({
      title: tr("Parts fitted"),
      rows: d.parts.map((pt) => ({
        left: pt.name || partName(pt.kind),
        sub: [pt.replacedAt ? tr("{0} · fitted {1}, replaced {2}", [partName(pt.kind), day(pt.fittedAt), day(pt.replacedAt)]) : tr("{0} · fitted {1}", [partName(pt.kind), day(pt.fittedAt)]), storyLine(pt.story, dist)].filter(Boolean).join(' · '),
        right: dist(pt.fittedKm),
      })),
    });
  if (d.costs)
    sections.push({
      title: tr("What it cost the seller"),
      rows: [...d.costs.byCategory.map((c) => ({ left: costName(c.key), right: moneyText(c.amount, d.costs!.currency, 0) })), { left: tr("Total"), right: moneyText(d.costs.total, d.costs.currency, 0) }],
    });
  if (d.documents?.length)
    sections.push({
      title: tr("Documents"),
      rows: d.documents.map((doc) => ({ left: doc.kind === 'other' ? doc.name : kindInfo(doc.kind, d.official?.country ?? null).name, right: doc.expires ? tr("Until {0}", [day(Date.parse(doc.expires))]) : undefined })),
    });

  if (d.official || sections.length) {
    p = newPage();
    pages.push(p);
    ctx = p.ctx;
    y = M;
    const bottom = H - M - 50;
    const fresh = () => {
      footer(p, pages.length);
      p = newPage();
      pages.push(p);
      ctx = p.ctx;
      y = M;
    };

    if (d.official) {
      const reg = registerName(d.official.country);
      const regUrl = officialCheckUrl(d.official.country);
      ctx.font = `400 25px ${FONT}`;
      const note = wrap(ctx, tr("Tests, tax, recalls and the recorded mileage come from the register, not from the seller. Look it up there yourself before you buy."), textW - 60);
      const boxH = 104 + (d.official.plate ? 90 : 10) + note.length * 34 + (reg && regUrl ? 80 : 0);
      ctx.fillStyle = '#e7f4ea';
      ctx.strokeStyle = '#1f6f43';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.roundRect(M, y, textW, boxH, 16);
      ctx.fill();
      ctx.stroke();
      let oy = y + 50;
      ctx.fillStyle = '#123b25';
      ctx.font = `900 24px ${FONT}`;
      ctx.fillText(tr("Official record").toUpperCase(), M + 30, oy);
      oy += 24;
      if (d.official.plate) {
        ctx.font = `900 40px ${FONT}`;
        const plw = ctx.measureText(d.official.plate).width + 40;
        ctx.fillStyle = '#ffd43b';
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.roundRect(M + 30, oy, plw, 64, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#111';
        ctx.fillText(d.official.plate, M + 50, oy + 47);
        oy += 90;
      } else oy += 10;
      ctx.fillStyle = '#123b25';
      ctx.font = `400 25px ${FONT}`;
      note.forEach((l, i) => ctx.fillText(l, M + 30, oy + 20 + i * 34));
      oy += note.length * 34 + 20;
      if (reg && regUrl) {
        ctx.font = `700 25px ${FONT}`;
        ctx.fillText(reg, M + 30, oy + 22);
        ctx.font = `400 22px ${FONT}`;
        ctx.fillText(regUrl, M + 30, oy + 52);
      }
      y += boxH + 40;
    }

    if (sections.length) {
      ctx.fillStyle = MUTED;
      ctx.font = `500 23px ${FONT}`;
      for (const l of wrap(ctx, tr("Below is what the seller kept in Blacktop. Blacktop hasn't checked it."), textW)) {
        ctx.fillText(l, M, y);
        y += 32;
      }
      y += 16;
    }
    for (const s of sections) {
      if (y + 140 > bottom) fresh();
      ctx.fillStyle = INK;
      ctx.font = `900 24px ${FONT}`;
      ctx.fillText(s.title.toUpperCase(), M, y + 24);
      y += 44;
      for (const r of s.rows) {
        ctx.font = `700 27px ${FONT}`;
        const rightW = r.right ? ctx.measureText(r.right).width + 30 : 0;
        const left = wrap(ctx, r.left, textW - rightW);
        ctx.font = `400 22px ${FONT}`;
        const subs = r.sub ? wrap(ctx, r.sub, textW - rightW) : [];
        const rowH = 18 + left.length * 34 + subs.length * 28 + 14;
        if (y + rowH > bottom) {
          fresh();
          ctx.fillStyle = INK;
          ctx.font = `900 24px ${FONT}`;
          ctx.fillText(s.title.toUpperCase(), M, y + 24);
          y += 44;
        }
        let ry = y + 18 + 26;
        ctx.fillStyle = INK;
        ctx.font = `700 27px ${FONT}`;
        left.forEach((l) => {
          ctx.fillText(l, M, ry);
          ry += 34;
        });
        ctx.fillStyle = MUTED;
        ctx.font = `400 22px ${FONT}`;
        subs.forEach((l) => {
          ctx.fillText(l, M, ry - 6);
          ry += 28;
        });
        if (r.right) {
          ctx.fillStyle = r.tone === 'over' ? '#b3261e' : r.tone === 'warn' ? '#9a6b00' : INK;
          ctx.font = `700 25px ${FONT}`;
          ctx.textAlign = 'right';
          ctx.fillText(r.right, W - M, y + 18 + 26);
          ctx.textAlign = 'left';
        }
        y += rowH;
        ctx.strokeStyle = RULE;
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(M, y);
        ctx.lineTo(W - M, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      y += 36;
    }
    footer(p, pages.length);
  }

  const jpegs = await Promise.all(
    pages.map(
      (pg) =>
        new Promise<Uint8Array>((ok, fail) =>
          pg.canvas.toBlob(
            (b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a)), fail) : fail(new Error('no picture'))),
            'image/jpeg',
            0.86,
          ),
        ),
    ),
  );
  const s = PT_W / W;
  const linkRect: [number, number, number, number] = [link.x * s, PT_H - (link.y + link.h) * s, (link.x + link.w) * s, PT_H - link.y * s];
  return { blob: pdfOfPages(jpegs, url, linkRect), pages: pages.length };
}

/** A PDF of full-page JPEGs (A4), with one link on the first page. */
export function pdfOfPages(jpegs: Uint8Array[], url: string, rect: [number, number, number, number]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const put = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? enc.encode(b) : b;
    parts.push(u);
    size += u.length;
  };
  const obj = (n: number, body: () => void) => {
    offsets[n] = size;
    put(`${n} 0 obj\n`);
    body();
    put('\nendobj\n');
  };
  // 1 catalog, 2 pages, 3 the link; then three a page: page, contents, image.
  const n = jpegs.length;
  const pageId = (i: number) => 4 + i * 3;
  const safeUrl = url.replace(/[\\()]/g, (c) => `\\${c}`);
  put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  obj(1, () => put('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => put(`<< /Type /Pages /Count ${n} /Kids [${jpegs.map((_, i) => `${pageId(i)} 0 R`).join(' ')}] >>`));
  obj(3, () => put(`<< /Type /Annot /Subtype /Link /Rect [${rect.map((v) => v.toFixed(2)).join(' ')}] /Border [0 0 0] /A << /S /URI /URI (${safeUrl}) >> >>`));
  jpegs.forEach((jpg, i) => {
    const id = pageId(i);
    const content = `q ${PT_W} 0 0 ${PT_H} 0 0 cm /Im0 Do Q`;
    obj(id, () =>
      put(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PT_W} ${PT_H}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R${i === 0 ? ' /Annots [3 0 R]' : ''} >>`),
    );
    obj(id + 1, () => {
      put(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
    });
    obj(id + 2, () => {
      put(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
      put(jpg);
      put('\nendstream');
    });
  });
  const total = 4 + n * 3;
  const xref = size;
  put(`xref\n0 ${total}\n0000000000 65535 f \n`);
  for (let i = 1; i < total; i++) put(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  put(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}
