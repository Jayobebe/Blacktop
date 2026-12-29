/**
 * The road cards' library (`npm run roadcards:build`): the roads in road-cards/list.ts traced, measured and drawn.
 *
 * Each road's line is asked of a public router once (kept in node_modules/.cache/road-cards; delete a road's
 * file to ask again) and cut to where its own number or name begins and ends, or joined up from its pieces
 * where no router takes it whole; with no cache, the line already in public/roads is used. Bends are the pace notes' own count (pacenoteMaths), heights the elevation
 * tiles', cleaned as a route's are (lib/climbs). Writes:
 *   src/features/roadcards/roads.json  what a card says, and the box to look for rides in
 *   public/roads/<id>.json             the line, read only when a ride has been near it
 *   public/roads/<id>.png              the card's picture: the real ground round its bendiest stretch, in pixels
 * Lines © OpenStreetMap contributors, ODbL. `-- --only=stelvio,furka` draws just those (the rest are kept).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { buildCorners } from '../src/features/map/lib/pacenoteMaths';
import { put } from '../src/features/ride/lib/trackCodec';
import { readLine } from '../src/features/roadcards/lib/roadMaths';
import { cleanProfile, summarise } from '../src/lib/climbs';
import { LIST, WAYS } from './road-cards/list';

type LngLat = [number, number];
const CACHE = 'node_modules/.cache/road-cards';
const INDEX = 'src/features/roadcards/roads.json';
mkdirSync(CACHE, { recursive: true });
mkdirSync('public/roads', { recursive: true });
mkdirSync('src/features/roadcards', { recursive: true });
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const M = 111_320;
const rad = Math.PI / 180;
const metres = (a: LngLat, b: LngLat) => Math.hypot((b[1] - a[1]) * M, (b[0] - a[0]) * M * Math.cos(((a[1] + b[1]) / 2) * rad));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ── The lines ──
const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const UA = { 'User-Agent': 'road-card-build/1.0' };
async function fromWays(id: string): Promise<LngLat[]> {
  const [filter, box, from, to, jump = 600] = WAYS[id];
  type Way = { nodes: number[]; geometry: { lat: number; lon: number }[] };
  let ways: Way[] = [];
  for (let i = 0; i < 6 && !ways.length; i++) {
    try {
      const r = await fetch(HOSTS[i % 3], { method: 'POST', headers: { ...UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(`[out:json][timeout:25];way["highway"]${filter}(${box});out body geom;`), signal: AbortSignal.timeout(30_000) });
      ways = ((await r.json()) as { elements: Way[] }).elements;
    } catch {
      await sleep(2000);
    }
  }
  if (!ways.length) throw new Error('no pieces');
  const at = new Map<number, LngLat>();
  const next = new Map<number, [number, number][]>();
  const join = (a: number, b: number, w: number) => {
    next.set(a, [...(next.get(a) ?? []), [b, w]]);
    next.set(b, [...(next.get(b) ?? []), [a, w]]);
  };
  for (const w of ways)
    w.nodes.forEach((n, i) => {
      at.set(n, [w.geometry[i].lon, w.geometry[i].lat]);
      if (i) join(w.nodes[i - 1], n, metres(at.get(w.nodes[i - 1])!, at.get(n)!));
    });
  // A break in the name (a bridge, a town's street) is jumped, dearly.
  const ends = ways.flatMap((w) => [w.nodes[0], w.nodes[w.nodes.length - 1]]);
  for (const a of ends)
    for (const b of ends) {
      const l = a < b ? metres(at.get(a)!, at.get(b)!) : Infinity;
      if (l < jump) join(a, b, l * 8 + 50);
    }
  const near = ([lat, lng]: [number, number]) => [...at].reduce((o, [n, p]) => (metres(p, [lng, lat]) < o[1] ? [n, metres(p, [lng, lat])] : o), [0, Infinity])[0];
  const [a, b] = [near(from), near(to)];
  const cost = new Map([[a, 0]]);
  const via = new Map<number, number>();
  const open = new Set([a]);
  while (open.size) {
    const u = [...open].reduce((x, y) => (cost.get(y)! < cost.get(x)! ? y : x));
    open.delete(u);
    if (u === b) break;
    for (const [v, w] of next.get(u) ?? [])
      if (cost.get(u)! + w < (cost.get(v) ?? Infinity)) {
        cost.set(v, cost.get(u)! + w);
        via.set(v, u);
        open.add(v);
      }
  }
  if (!via.has(b)) throw new Error("its pieces don't join up");
  const line: LngLat[] = [];
  for (let n: number | undefined = b; n !== undefined; n = via.get(n)) line.push(at.get(n)!);
  return line.reverse();
}
interface Step { name?: string; ref?: string; distance: number; geometry: { coordinates: LngLat[] } }
async function lineOf(id: string, rx: string[], pts: string): Promise<LngLat[]> {
  const file = `${CACHE}/${id}.json`;
  let had = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  // The line in the app is as good as a fresh one, and some were hard to get: routers go round passes shut for winter.
  const shipped = `public/roads/${id}.json`;
  if (!had && existsSync(shipped)) return readLine(JSON.parse(readFileSync(shipped, 'utf8')).line);
  if (!had) {
    if (WAYS[id]) had = { line: await fromWays(id) };
    else {
      const url = `https://router.project-osrm.org/route/v1/driving/${pts.split(';').map((p) => p.split(',').reverse().join(',')).join(';')}?overview=full&steps=true&geometries=geojson&continue_straight=true`;
      had = await (await fetch(url, { headers: UA, signal: AbortSignal.timeout(40_000) })).json();
      if (had.code !== 'Ok') throw new Error(had.code);
      await sleep(1100);
    }
    writeFileSync(file, JSON.stringify(had));
  }
  if (had.line) return had.line;
  const steps: Step[] = had.routes[0].legs.flatMap((l: { steps: Step[] }) => l.steps).filter((s: Step) => s.distance > 0);
  const re = rx[0] === '*' ? null : new RegExp(rx.join('|'));
  const on = steps.map((s) => !re || re.test(`${s.ref ?? ''}/${s.name ?? ''}`));
  const kept = steps.slice(on.indexOf(true), on.lastIndexOf(true) + 1);
  const total = kept.reduce((a, s) => a + s.distance, 0);
  const share = kept.reduce((a, s) => a + (!re || re.test(`${s.ref ?? ''}/${s.name ?? ''}`) ? s.distance : 0), 0) / total;
  if (!(share > 0.85)) throw new Error(`only ${Math.round(share * 100)}% of it is the road`);
  return kept.flatMap((s, i) => s.geometry.coordinates.slice(i ? 1 : 0));
}

/** Douglas-Peucker, metres. */
function simplify(line: LngLat[], tol: number): LngLat[] {
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const todo: [number, number][] = [[0, line.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    const kx = M * Math.cos(line[a][1] * rad);
    const [dx, dy] = [(line[b][0] - line[a][0]) * kx, (line[b][1] - line[a][1]) * M];
    const l2 = dx * dx + dy * dy;
    let far = tol;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = [(line[i][0] - line[a][0]) * kx, (line[i][1] - line[a][1]) * M];
      const t = l2 ? Math.max(0, Math.min(1, (x * dx + y * dy) / l2)) : 0;
      const d = Math.hypot(x - t * dx, y - t * dy);
      if (d > far) [far, at] = [d, i];
    }
    if (at > 0) {
      keep[at] = 1;
      todo.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

// ── The ground ──
function readPng(buf: Buffer): Float32Array {
  const idat: Buffer[] = [];
  let bpp = 3;
  for (let i = 8; i < buf.length; ) {
    const n = buf.readUInt32BE(i);
    const type = buf.toString('latin1', i + 4, i + 8);
    if (type === 'IHDR') bpp = buf[i + 17] === 6 ? 4 : 3;
    if (type === 'IDAT') idat.push(buf.subarray(i + 8, i + 8 + n));
    i += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const row = 256 * bpp;
  const px = new Uint8Array(row * 256);
  for (let y = 0; y < 256; y++) {
    const f = raw[y * (row + 1)];
    for (let x = 0; x < row; x++) {
      const a = x >= bpp ? px[y * row + x - bpp] : 0;
      const b = y ? px[(y - 1) * row + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * row + x - bpp] : 0;
      const p = a + b - c;
      const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
      const add = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      px[y * row + x] = raw[y * (row + 1) + 1 + x] + add;
    }
  }
  const out = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) out[i] = px[i * bpp] * 256 + px[i * bpp + 1] + px[i * bpp + 2] / 256 - 32768;
  // A tower standing over everything 175 m away is a bad reading, not a mountain.
  const was = out.slice();
  for (let y = 5; y < 251; y++)
    for (let x = 5; x < 251; x++) {
      const i = y * 256 + x;
      const round = [was[i - 5], was[i + 5], was[i - 1280], was[i + 1280]];
      if (was[i] > Math.max(...round) + 250) out[i] = (round[0] + round[1] + round[2] + round[3]) / 4;
    }
  return out;
}
const Z = 12;
class Ground {
  private tiles = new Map<string, Promise<Float32Array | null>>();
  private got = new Map<string, Float32Array | null>();
  private load(k: string) {
    let t = this.tiles.get(k);
    if (!t) {
      t = (async () => {
        for (let i = 0; i < 4; i++) {
          try {
            const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${Z}/${k}.png`, { signal: AbortSignal.timeout(15_000) });
            if (r.ok) return readPng(Buffer.from(await r.arrayBuffer()));
          } catch {
            /* again */
          }
          await sleep(500 * (i + 1));
        }
        return null;
      })();
      this.tiles.set(k, t);
      void t.then((v) => this.got.set(k, v));
    }
    return t;
  }
  xy([lng, lat]: LngLat): [number, number] {
    const n = 2 ** Z;
    return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2) * n];
  }
  async need(points: LngLat[]) {
    const keys = [...new Set(points.map((p) => this.xy(p).map(Math.floor).join('/')))];
    for (let i = 0; i < keys.length; i += 12) await Promise.all(keys.slice(i, i + 12).map((k) => this.load(k)));
  }
  at(p: LngLat): number {
    const [x, y] = this.xy(p);
    const t = this.got.get(`${Math.floor(x)}/${Math.floor(y)}`);
    if (!t) return NaN;
    const fx = Math.max(0, Math.min(254.99, (x % 1) * 256 - 0.5));
    const fy = Math.max(0, Math.min(254.99, (y % 1) * 256 - 0.5));
    const [i, j, u, v] = [Math.floor(fx), Math.floor(fy), fx % 1, fy % 1];
    return (t[j * 256 + i] * (1 - u) + t[j * 256 + i + 1] * u) * (1 - v) + (t[(j + 1) * 256 + i] * (1 - u) + t[(j + 1) * 256 + i + 1] * u) * v;
  }
}

// ── The pictures ──
const [W, H] = [132, 99];
type RGB = [number, number, number];
const hex = (s: string) => s.split(' ').map((c): RGB => [parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16)]);
/** Dark to light: the low ground, the ground higher up, the steep rock. */
const LANDS: Record<string, [RGB[], RGB[], RGB[]]> = {
  alps: [hex('16301f 24482a 3a6636 5b8443'), hex('3a4d2f 566b3b 7d8a4e a3a868'), hex('33363f 50545e 757a82 a0a5aa')],
  moor: [hex('1c2f1e 31482a 4c6535 71823f'), hex('3a2f2c 5b4636 806347 a58a5c'), hex('34343a 4e4f55 6f7175 94979a')],
  warm: [hex('28341d 45512a 6b7038 96924f'), hex('4b4426 6f6236 988450 c2ab70'), hex('4d3b34 77594a a68268 cfae8e')],
  desert: [hex('4a2a20 74412b a3643b cc9156'), hex('57301f 8a4c30 ba7445 dda36a'), hex('43241f 6f3a2d 9d583d c98358')],
  jungle: [hex('0d2b1d 174429 28633a 488a48'), hex('16382a 28573a 47794a 749a5c'), hex('2d3432 474f49 69726a 949b8e')],
  fall: [hex('2a2718 53401e 8a5a24 b8842f'), hex('3f2a1c 733f20 a85a28 d08a3a'), hex('33323a 504e57 74727a 9e9ca0')],
};
const SKIES = [
  { sky: hex('1b2c5a 3f5f9c 7fa3cf c9dcea'), snow: hex('8fa3c4 b9c8dd dce6f0 ffffff'), light: 1, tint: [1, 1, 1], sun: -40, stars: false },
  { sky: hex('1c1740 5b2a63 c14f5e f7a35c'), snow: hex('7a6a9a b98aa8 eab4ae ffe6cf'), light: 0.96, tint: [1.12, 0.94, 0.86], sun: -75, stars: false },
  { sky: hex('0b0d24 16204a 2c3f78 5a74a8'), snow: hex('4e5f94 7488b8 a2b4d8 d6e2f6'), light: 0.74, tint: [0.78, 0.9, 1.25], sun: 60, stars: true },
  { sky: hex('24406e 5a86b0 a9c7cf f4e3b8'), snow: hex('93a2b8 c2ccd6 ebe7da fffaf0'), light: 1.02, tint: [1.06, 1.0, 0.92], sun: 70, stars: false },
];
const SEA = hex('0b2038 12365a 1f5680 4b8fae');
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const LAND_OF: Record<string, string> = { GB: 'moor', IM: 'moor', IE: 'moor', NO: 'alps', US: 'alps', CA: 'alps', ES: 'warm', PT: 'warm', IT: 'alps', HR: 'warm', ME: 'warm', TR: 'warm', CL: 'desert', ZA: 'warm', MA: 'desert', AE: 'desert', IN: 'desert', VN: 'jungle', TH: 'jungle', TW: 'jungle', JP: 'fall', BR: 'jungle', AU: 'warm', NZ: 'alps' };
const LAND: Record<string, string> = { 'deals-gap': 'fall', cherohala: 'fall', 'skyline-drive': 'fall', 'blue-ridge': 'fall', kancamagus: 'fall', 'cabot-trail': 'fall', 'angeles-crest': 'warm', 'big-sur': 'warm', hana: 'jungle', overseas: 'jungle', 'hill-country': 'warm', 'pikes-peak': 'desert', needles: 'moor', amalfi: 'warm', 'orientale-sarda': 'warm', ventoux: 'warm', verdon: 'warm', 'route-napoleon': 'warm', cheddar: 'moor', milford: 'jungle', transalpina: 'fall', 'great-alpine': 'moor' };
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

interface View { score: number; depth: Float32Array; hit: Float32Array; road: Uint8Array }

async function draw(id: string, country: string, line: LngLat[], ground: Ground): Promise<Buffer> {
  // The four kilometres with the most going on in the least room: hairpins stacked up a hillside before anything.
  const pts: LngLat[] = [];
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const l = metres(line[i - 1], line[i]);
    let d = left;
    for (; d < l; d += 25) pts.push([line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * d) / l, line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * d) / l]);
    left = d - l;
  }
  const kx = M * Math.cos(pts[0][1] * rad);
  const way = pts.map((p, i) => Math.atan2((pts[Math.min(pts.length - 1, i + 2)][0] - p[0]) * kx, (pts[Math.min(pts.length - 1, i + 2)][1] - p[1]) * M));
  const span = Math.min(160, pts.length - 1);
  let best = 0;
  let most = -1;
  for (let a = 0; a + span < pts.length; a += 20) {
    let s = 0;
    for (let i = a + 1; i <= a + span; i++) s += Math.min(0.5, Math.abs(((way[i] - way[i - 1] + 3 * Math.PI) % (2 * Math.PI)) - Math.PI));
    s += Math.abs((ground.at(pts[a + span]) || 0) - (ground.at(pts[a]) || 0)) / 40;
    const win = pts.slice(a, a + span + 1);
    const wide = (k: 0 | 1, by: number) => (Math.max(...win.map((p) => p[k])) - Math.min(...win.map((p) => p[k]))) * by;
    s /= 1.2 + Math.hypot(wide(0, kx), wide(1, M)) / 1000;
    if (s > most) [most, best] = [s, a];
  }
  const part = pts.slice(best, best + span + 1);
  const mid: LngLat = [part.reduce((a, p) => a + p[0], 0) / part.length, part.reduce((a, p) => a + p[1], 0) / part.length];
  const mx = M * Math.cos(mid[1] * rad);
  const size = Math.max(...part.map((p) => Math.hypot((p[0] - mid[0]) * mx, (p[1] - mid[1]) * M)));
  // The ground all round, in metres from the middle.
  const reach = 19_000;
  const cells: LngLat[] = [];
  for (let x = -reach; x <= reach; x += 2500) for (let y = -reach; y <= reach; y += 2500) cells.push([mid[0] + x / mx, mid[1] + y / M]);
  await ground.need(cells);
  const G = 384;
  const cell = (2 * reach) / G;
  const map = new Float32Array(G * G);
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) map[j * G + i] = ground.at([mid[0] + (-reach + i * cell) / mx, mid[1] + (-reach + j * cell) / M]) || 0;
  const fine = (x: number, y: number) => {
    // Near the middle straight from the tiles, further out from the grid.
    if (Math.abs(x) < 6500 && Math.abs(y) < 6500) return ground.at([mid[0] + x / mx, mid[1] + y / M]) || 0;
    const i = Math.max(0, Math.min(G - 1, Math.round((x + reach) / cell)));
    const j = Math.max(0, Math.min(G - 1, Math.round((y + reach) / cell)));
    return map[j * G + i];
  };
  const base = part.reduce((a, p) => a + (ground.at(p) || 0), 0) / part.length;
  const relief = Math.max(...part.map((p) => ground.at(p) || 0)) - Math.min(...part.map((p) => ground.at(p) || 0));
  const lift = relief < 120 ? 1.9 : relief < 250 ? 1.5 : 1.2;
  const F = 125;
  const road3 = pts.map((p, i) => [(p[0] - mid[0]) * mx, (p[1] - mid[1]) * M, i >= best && i <= best + span ? 1 : 0]).filter(([x, y]) => Math.hypot(x, y) < 14_000);
  const view = (turn: number, R: number, high: number): View => {
    const [s, c] = [Math.sin(turn), Math.cos(turn)];
    const [ex, ey] = [-s * R, -c * R];
    let eh = base * lift + R * high;
    eh = Math.max(eh, fine(ex, ey) * lift + 140);
    const horizon = 58 - ((eh - base * lift) / R) * F;
    const depth = new Float32Array(W * H).fill(Infinity);
    const hit = new Float32Array(W * H * 2);
    for (let px = 0; px < W; px++) {
      const k = (px + 0.5 - W / 2) / F;
      let top = H;
      for (let d = 120; d < 17_000 && top > 0; d *= 1.006) {
        const x = ex + s * d + c * k * d;
        const y = ey + c * d - s * k * d;
        const sy = Math.ceil(horizon + ((eh - Math.max(0, fine(x, y)) * lift) / d) * F);
        for (let py = Math.max(0, sy); py < top; py++) {
          depth[py * W + px] = d;
          hit[(py * W + px) * 2] = x;
          hit[(py * W + px) * 2 + 1] = y;
        }
        top = Math.min(top, Math.max(0, sy));
      }
    }
    const road = new Uint8Array(W * H);
    let seen = 0;
    let last: [number, number] | null = null;
    for (const [x, y, star] of road3) {
      const d = (x - ex) * s + (y - ey) * c;
      const px = W / 2 + (((x - ex) * c - (y - ey) * s) / d) * F;
      const py = horizon + ((eh - Math.max(0, fine(x, y)) * lift) / d) * F;
      const [i, j] = [Math.round(px - 0.5), Math.round(py - 0.5)];
      const ok = d > 120 && d < 11_000 && i >= 0 && i < W && j >= 0 && j < H && depth[Math.max(0, j - 0) * W + i] > d * 0.93 - 60;
      if (!ok) {
        last = null;
        continue;
      }
      const steps = last && Math.hypot(last[0] - i, last[1] - j) < 14 ? Math.max(1, Math.abs(last[0] - i), Math.abs(last[1] - j)) : 1;
      for (let q = 1; q <= steps; q++) {
        const [u, v] = last && steps > 1 ? [Math.round(last[0] + ((i - last[0]) * q) / steps), Math.round(last[1] + ((j - last[1]) * q) / steps)] : [i, j];
        if (!road[v * W + u]) seen += star ? 1 : 0.15;
        road[v * W + u] = Math.max(road[v * W + u], d < 2600 ? 2 : 1);
      }
      last = [i, j];
    }
    let sky = 0;
    for (let i = 0; i < W * H; i++) if (depth[i] === Infinity) sky++;
    const share = sky / (W * H);
    return { score: Math.min(seen, 420) - (share < 0.08 ? 90 : 0) - (share > 0.42 ? 200 * (share - 0.42) : 0), depth, hit, road };
  };
  let shot: View | null = null;
  for (const [R, high] of [[Math.max(1500, Math.min(5500, size * 1.9)), 0.38], [Math.max(1250, Math.min(4600, size * 1.55)), 0.46]])
    for (let k = 0; k < 16; k++) {
      const v = view((k / 16) * 2 * Math.PI, R, high);
      if (!shot || v.score > shot.score) shot = v;
    }
  const { depth, hit, road } = shot!;
  const sky = SKIES[hash(id) % SKIES.length];
  const land = LANDS[LAND[id] ?? LAND_OF[country] ?? 'alps'];
  // Snow lies lower the further from the equator.
  const snow = Math.max(150, 6300 - Math.abs(mid[1]) * 70) + (LAND_OF[country] === 'moor' ? 5000 : 0) + (Math.abs(mid[1]) > 58 ? 150 : 0);
  const out = new Uint8Array(W * H * 3);
  const tone = (t: number, x: number, y: number, n = 4) => Math.max(0, Math.min(n - 1, Math.floor(t * n + (BAYER[(y % 4) * 4 + (x % 4)] / 16 - 0.5) * 0.45)));
  const mixTo = (c: RGB, d: RGB, t: number): RGB => [c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t, c[2] + (d[2] - c[2]) * t];
  const [lx, ly] = [Math.sin(sky.sun * rad), Math.cos(sky.sun * rad)];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      let c: RGB;
      const d = depth[i];
      if (d === Infinity) {
        c = sky.sky[tone(Math.min(0.99, y / 40), x, y)];
        if (sky.stars && y < 26 && hash(`${id}${x},${y}`) % 97 === 0) c = [226, 234, 255];
      } else {
        const [gx, gy] = [hit[i * 2], hit[i * 2 + 1]];
        const e = Math.max(30, d * 0.012);
        const h = fine(gx, gy);
        const nx = ((fine(gx + e, gy) - fine(gx - e, gy)) / (2 * e)) * lift;
        const ny = ((fine(gx, gy + e) - fine(gx, gy - e)) / (2 * e)) * lift;
        const n = Math.hypot(nx, ny, 1);
        const lit = Math.max(0, Math.min(0.99, 0.62 * ((-nx * lx - ny * ly) / n) + 0.62 / n));
        const steep = Math.hypot(nx, ny) / lift;
        const rough = (hash(`${Math.round(gx / 90)}|${Math.round(gy / 90)}`) % 100) / 100 - 0.5;
        if (h <= (id === 'overseas' ? 0.5 : 6) && steep < 0.02) c = SEA[tone(0.35 + (1 - Math.min(1, d / 14_000)) * 0.2 + (y % 3 === 0 ? 0.12 : 0), x, y)];
        else if (h > snow + rough * 260 && steep < 0.95) c = sky.snow[tone(lit * 0.75 + 0.25, x, y)];
        else if (steep > 0.62 + rough * 0.15) c = land[2][tone(lit, x, y)];
        else c = land[h > snow * 0.62 + rough * 200 || (LAND_OF[country] === 'moor' && h > 330 + rough * 120) ? 1 : 0][tone(lit, x, y)];
        c = [c[0] * sky.tint[0] * sky.light, c[1] * sky.tint[1] * sky.light, c[2] * sky.tint[2] * sky.light];
        // The far hills fade into the sky, in steps.
        c = mixTo(c, sky.sky[3], Math.min(0.6, (Math.floor(Math.max(0, d - 3500) / 1800) * 1800) / 17_000));
      }
      out.set(c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), i * 3);
    }
  // The road: a dark edge, then its line lit.
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (road[y * W + x])
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const [u, v] = [x + dx, y + dy];
          if (u >= 0 && v >= 0 && u < W && v < H && !road[v * W + u]) for (let k = 0; k < 3; k++) out[(v * W + u) * 3 + k] *= road[y * W + x] === 2 ? 0.45 : 0.65;
        }
  for (let i = 0; i < W * H; i++) if (road[i]) out.set(sky.stars ? [255, 214, 120] : [255, 246, 214], i * 3);
  return writePng(out);
}
const CRC = Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
function writePng(rgb: Uint8Array): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    let c = 0xffffffff;
    for (const v of b) c = CRC[(c ^ v) & 255] ^ (c >>> 8);
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE((c ^ 0xffffffff) >>> 0);
    return Buffer.concat([head, b, tail]);
  };
  // Few enough colours for a palette, which keeps a picture to a few kilobytes.
  let bits = 0;
  let seen = new Map<number, number>();
  const key = (i: number) => ((rgb[i] >> bits) << 16) | ((rgb[i + 1] >> bits) << 8) | (rgb[i + 2] >> bits);
  for (; ; bits++) {
    seen = new Map();
    for (let i = 0; i < rgb.length; i += 3) if (!seen.has(key(i))) seen.set(key(i), i);
    if (seen.size <= 256) break;
  }
  const plte = Buffer.alloc(seen.size * 3);
  const no = new Map<number, number>();
  for (const [k, i] of seen) {
    plte.set(rgb.subarray(i, i + 3), no.size * 3);
    no.set(k, no.size);
  }
  const raw = Buffer.alloc((W + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw[y * (W + 1) + 1 + x] = no.get(key((y * W + x) * 3))!;
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 3, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ── Every road ──
interface Made { id: string; name: string; country: string; m: number; bends: number; top: number; climb: number; winter?: true; box: [number, number, number, number]; ends: [LngLat, LngLat]; tier: string }
const rows = LIST.trim().split('\n').map((l) => l.split('|'));
const before: Made[] = existsSync(INDEX) ? JSON.parse(readFileSync(INDEX, 'utf8')) : [];
const made = new Map(before.map((r) => [r.id, r]));
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
let turn = 0;

const work = async () => {
  while (turn < rows.length) {
    const f = [...rows[turn++]];
    const winter = f[f.length - 1] === 'w' && !!f.pop();
    const pts = f.pop()!;
    const [id, name, country, ...rx] = f;
    if (only && !only.includes(id)) continue;
    try {
      const raw = (await lineOf(id, rx, pts)).filter((p, i, a) => !i || metres(p, a[i - 1]) > 0.5);
      const cum = [0];
      for (let i = 1; i < raw.length; i++) cum.push(cum[i - 1] + metres(raw[i - 1], raw[i]));
      const length = cum[cum.length - 1];
      const bends = buildCorners({ coords: raw, cum, length, maneuvers: [], legEnds: [length] }).length;
      const ground = new Ground();
      const step = Math.max(40, length / 4000);
      const along: LngLat[] = [];
      for (let d = 0, i = 0; d <= length; d += step) {
        while (i < cum.length - 2 && cum[i + 1] < d) i++;
        const t = (d - cum[i]) / (cum[i + 1] - cum[i] || 1);
        along.push([raw[i][0] + (raw[i + 1][0] - raw[i][0]) * t, raw[i][1] + (raw[i + 1][1] - raw[i][1]) * t]);
      }
      await ground.need(along);
      const s = summarise(cleanProfile({ step, ele: along.map((p) => ground.at(p)) }));
      const line = simplify(raw, 4);
      const text: string[] = [];
      let [x, y] = [0, 0];
      for (const p of line) {
        const [a, b] = [Math.round(p[0] * 1e5), Math.round(p[1] * 1e5)];
        put(text, a - x);
        put(text, b - y);
        [x, y] = [a, b];
      }
      writeFileSync(`public/roads/${id}.json`, JSON.stringify({ line: text.join('') }));
      const png = await draw(id, country, raw, ground);
      writeFileSync(`public/roads/${id}.png`, png);
      const lng = raw.map((p) => p[0]);
      const lat = raw.map((p) => p[1]);
      const lo = (v: number[]) => v.reduce((a, b) => Math.min(a, b));
      const hi = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
      made.set(id, { id, name, country, m: Math.round(length), bends, top: Math.round(s?.max ?? 0), climb: Math.round(Math.max(s?.gain ?? 0, s?.loss ?? 0)), ...(winter ? { winter: true as const } : {}), box: [lo(lng), lo(lat), hi(lng), hi(lat)].map(r5) as Made['box'], ends: [raw[0], raw[raw.length - 1]].map((p) => p.map(r5)) as Made['ends'], tier: '' });
    } catch (e) {
      console.log(`${id}: ${(e as Error).message}`);
    }
  }
};
await Promise.all([0, 1, 2, 3, 4].map(work));
// How much road a card is: its bends, its climbing and its length, each against the others'.
const all = rows.map((f) => made.get(f[0])).filter((r): r is Made => !!r);
const rank = (of: (r: Made) => number) => {
  const v = all.map(of).sort((a, b) => a - b);
  return (r: Made) => v.indexOf(of(r)) / Math.max(1, v.length - 1);
};
const [b, c, m] = [rank((r) => r.bends), rank((r) => r.climb), rank((r) => r.m)];
const worth = (r: Made) => b(r) * 0.4 + c(r) * 0.35 + m(r) * 0.25;
const order = [...all].sort((x, y) => worth(y) - worth(x));
const CUT: [string, number][] = [['orion', 0.05], ['polyatomic', 0.14], ['ruby', 0.3], ['diamond', 0.52], ['gold', 0.76], ['bronze', 1]];
order.forEach((r, i) => (r.tier = CUT.find(([, to]) => (i + 1) / order.length <= to + 1e-9)![0]));
writeFileSync(INDEX, `[\n${all.map((r) => JSON.stringify(r)).join(',\n')}\n]\n`);
console.log(order.map((r) => `${r.tier.padEnd(10)} ${r.id.padEnd(18)} ${(r.m / 1000).toFixed(1).padStart(6)} km  ${String(r.bends).padStart(4)} bends  top ${String(r.top).padStart(4)} m  up ${r.climb} m`).join('\n'));
