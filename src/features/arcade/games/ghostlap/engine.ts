/**
 * Ghost Lap's racing: the car or bike on a GameTrack (physics in metres and
 * seconds, so 60 Hz and 120 Hz phones race the same), and the pseudo-3D road
 * drawn the old arcade way (each segment projected as a flat strip, bent by
 * the curves before it) onto a small canvas the page scales up without
 * smoothing, so it comes out as pixels. Imports nothing from the app.
 */
import { SEG_M, type GameTrack } from './track';

export interface Machine {
  kind: 'car' | 'bike';
  /** Top speed, m/s (on a circuit: a little under the real one). */
  vmax: number;
  /** Pull from a standstill, m/s². */
  accel: number;
  /** 0 (slides wide) to 1 (sticks). */
  grip: number;
}

/** A SwitchBack card's machine: its real top speed, its G-force rating for the pull, its Corners for grip. */
export function machineFor(card: { vehicle: 'car' | 'bike'; ratings: { g: number; corners: number } }, vmaxKmh: number): Machine {
  return {
    kind: card.vehicle,
    vmax: (Math.min(360, Math.max(120, vmaxKmh)) / 3.6) * 0.82,
    accel: 3 + (Math.min(100, card.ratings.g) / 100) * 8,
    grip: Math.min(1, Math.max(0, card.ratings.corners / 100)),
  };
}

export interface Racer {
  /** Metres into the race (laps run on from one to the next). */
  z: number;
  /** Across the road: -1 and 1 are its edges. */
  x: number;
  /** m/s. */
  v: number;
  /** How the machine is leaning / turning, for the sprite (-1 to 1). */
  lean: number;
}

export interface Controls {
  /** -1 (left) to 1 (right). */
  steer: number;
  brake: boolean;
}

/** The speed the corners are judged at: faster machines have to brake more. */
const V_REF = 70;

export function step(r: Racer, m: Machine, track: GameTrack, c: Controls, dt: number): void {
  const seg = track.segments[Math.floor(r.z / SEG_M) % track.segments.length];
  const off = Math.abs(r.x) > 1;
  // Throttle is always on; the brake and the grass take speed off.
  if (c.brake) r.v -= (m.kind === 'bike' ? 13 : 15) * dt;
  else r.v += m.accel * (1 - r.v / m.vmax) * dt;
  if (off && r.v > m.vmax * 0.32) r.v -= 22 * dt;
  r.v = Math.max(0, Math.min(m.vmax, r.v));

  const pct = r.v / V_REF;
  // Steering bites less at a crawl; the bend pushes outwards with speed squared, grip holds it.
  r.x += c.steer * dt * 2.3 * Math.min(1, 0.25 + pct * 1.2);
  r.x -= dt * 2 * pct * pct * seg.curve * 0.3 * (1.45 - m.grip);
  r.x = Math.max(-2.4, Math.min(2.4, r.x));
  r.lean += (c.steer - r.lean) * Math.min(1, dt * 8);
  r.z += r.v * dt;
}

// ── Drawing ──────────────────────────────────────────────────────────────────

const SL = 200; // a segment, in the camera's units
const RW = 1100; // half the road's width
const CAM_H = 950;
const DEPTH = 1 / Math.tan((50 * Math.PI) / 180);
const DRAW = 160; // segments ahead
const BAND = 3; // segments per stripe

export interface Look {
  accent: string;
  ghost: boolean;
}

interface Proj {
  x: number;
  y: number;
  w: number;
  scale: number;
}

/** Where the ghost is (metres into the race) and across the road, or null: none on the road ahead. */
export interface GhostAt {
  z: number;
  x: number;
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  track: GameTrack,
  me: Racer,
  m: Machine,
  ghost: GhostAt | null,
  look: Look,
  skyShift: number,
  t: number,
): void {
  const N = track.segments.length;
  const lapZ = ((me.z % track.length) + track.length) % track.length;
  const base = Math.floor(lapZ / SEG_M);
  const into = (lapZ % SEG_M) / SEG_M;
  const horizon = Math.round(H * 0.42);

  // Sky: night blue down to a glow in the accent on the horizon, and a far skyline that slides with the bends.
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, '#07080c');
  sky.addColorStop(0.7, '#141826');
  sky.addColorStop(1, '#262033');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, horizon + 2);
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = look.accent;
  ctx.fillRect(0, horizon - 3, W, 3);
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#10131c';
  for (let px = 0; px < W; px += 2) {
    const u = (px + skyShift) / W;
    const h = 6 + 5 * Math.sin(u * 9.1) + 4 * Math.sin(u * 23.7 + 1.3) + 3 * Math.sin(u * 51.3);
    ctx.fillRect(px, horizon - Math.max(1, Math.round(h)), 2, Math.max(1, Math.round(h)));
  }
  // Ground below the horizon (filled first; the road draws over it).
  ctx.fillStyle = '#17301d';
  ctx.fillRect(0, horizon, W, H - horizon);

  const camX = me.x * RW;
  let x = 0;
  let dx = -track.segments[base].curve * into;
  let maxY = H;
  const projected: Array<{ p1: Proj; p2: Proj; clip: number } | null> = [];

  const project = (worldX: number, z: number): Proj => {
    const scale = DEPTH / z;
    return {
      x: Math.round(W / 2 + scale * (worldX - camX) * (W / 2)),
      y: Math.round(horizon + scale * CAM_H * (H / 2)),
      w: Math.round(scale * RW * (W / 2)),
      scale,
    };
  };

  for (let n = 0; n < DRAW; n++) {
    const k = (base + n) % N;
    const seg = track.segments[k];
    const z1 = (n - into) * SL + 1;
    const z2 = z1 + SL;
    if (z1 <= 1) {
      x += dx;
      dx += seg.curve;
      projected.push(null);
      continue;
    }
    const p1 = project(x, z1);
    const p2 = project(x + dx, z2);
    x += dx;
    dx += seg.curve;
    projected.push({ p1, p2, clip: maxY });
    if (p2.y >= maxY || p1.y <= p2.y) continue;
    const light = Math.floor(k / BAND) % 2 === 0;
    // Grass, kerbs, tarmac, the centre line.
    ctx.fillStyle = light ? '#1d3a24' : '#18301e';
    ctx.fillRect(0, p2.y, W, p1.y - p2.y);
    const kerbW1 = Math.max(1, Math.round(p1.w * 0.12));
    const kerbW2 = Math.max(1, Math.round(p2.w * 0.12));
    quad(ctx, p1.x, p1.y, p1.w + kerbW1, p2.x, p2.y, p2.w + kerbW2, seg.kerb ? (light ? '#d23a2f' : '#f2f2f2') : light ? '#55585f' : '#4a4d54');
    quad(ctx, p1.x, p1.y, p1.w, p2.x, p2.y, p2.w, light ? '#3b3e45' : '#36393f');
    if (k < BAND * 2) {
      // The start / finish line: a chequer band.
      const cells = 8;
      for (let c = 0; c < cells; c++) {
        const f1 = -1 + (2 * c) / cells;
        const f2 = -1 + (2 * (c + 1)) / cells;
        ctx.fillStyle = (c + Math.floor(k / 2)) % 2 ? '#f2f2f2' : '#111';
        ctx.beginPath();
        ctx.moveTo(p1.x + p1.w * f1, p1.y);
        ctx.lineTo(p1.x + p1.w * f2, p1.y);
        ctx.lineTo(p2.x + p2.w * f2, p2.y);
        ctx.lineTo(p2.x + p2.w * f1, p2.y);
        ctx.fill();
      }
    } else if (light) {
      quad(ctx, p1.x, p1.y, Math.max(1, p1.w * 0.025), p2.x, p2.y, Math.max(0.5, p2.w * 0.025), '#c9c9c9');
    }
    maxY = p2.y;
  }

  // The ghost, where it is on the road ahead.
  if (ghost && look.ghost) {
    const ahead = ghost.z - me.z;
    if (ahead > 0 && ahead < (DRAW - 2) * SEG_M) {
      const n = ahead / SEG_M + into;
      const i = Math.floor(n);
      const f = n - i;
      const s = projected[i];
      if (s && s.p1.y > s.p2.y) {
        const px = s.p1.x + (s.p2.x - s.p1.x) * f;
        const py = s.p1.y + (s.p2.y - s.p1.y) * f;
        const w = s.p1.w + (s.p2.w - s.p1.w) * f;
        if (py <= s.clip + 2) {
          ctx.globalAlpha = 0.5;
          drawMachine(ctx, px + ghost.x * w, py, (w / RW) * 900, m.kind, 0, '#9fd8ff', t, true);
          ctx.globalAlpha = 1;
        }
      }
    }
  }

  // The player's own machine at the bottom of the screen; it shakes on the grass.
  const bump = Math.abs(me.x) > 1 && me.v > 2 ? Math.round(Math.sin(t * 60) * 1) : 0;
  drawMachine(ctx, W / 2, H - Math.round(H * 0.06) + bump, Math.min(W * 0.34, H * 0.5), m.kind, me.lean, look.accent, t, false);
}

function quad(ctx: CanvasRenderingContext2D, x1: number, y1: number, w1: number, x2: number, y2: number, w2: number, colour: string) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1 - w1, y1);
  ctx.lineTo(x1 + w1, y1);
  ctx.lineTo(x2 + w2, y2);
  ctx.lineTo(x2 - w2, y2);
  ctx.closePath();
  ctx.fill();
}

/**
 * The machine seen from behind, drawn in blocks on the small canvas so it comes out
 * as pixel art: `x`, `y` its bottom centre, `width` how wide it is there.
 */
function drawMachine(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, kind: 'car' | 'bike', lean: number, body: string, t: number, ghost: boolean) {
  const u = Math.max(0.5, width / 32); // one sprite pixel
  const px = (cx: number, cy: number, w: number, h: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(Math.round(x + cx * u), Math.round(y - (cy + h) * u), Math.max(1, Math.round(w * u)), Math.max(1, Math.round(h * u)));
  };
  if (kind === 'car') {
    const tilt = Math.round(lean * 1.5);
    px(-15, 0, 30, 2, 'rgba(0,0,0,0.45)'); // shadow
    px(-15, 1, 6, 6, '#0b0b0d'); // tyres
    px(9, 1, 6, 6, '#0b0b0d');
    px(-14, 4 + Math.max(0, -tilt), 28, 7, body); // body
    px(-11, 11, 22, 5, ghost ? body : '#141821'); // cabin glass
    px(-12, 10, 24, 1, body);
    px(-13, 7, 5, 2, '#ff3b30'); // tail lights
    px(8, 7, 5, 2, '#ff3b30');
    px(-4, 5, 8, 2, '#d9d9d9'); // plate
    px(-15, 15, 30, 2, ghost ? body : '#0b0b0d'); // wing
  } else {
    const k = Math.round(lean * 4); // the bike and rider lean into the bend
    px(-7, 0, 14, 2, 'rgba(0,0,0,0.45)');
    px(-2, 1, 4, 7, '#0b0b0d'); // rear tyre
    px(-4 + Math.round(k * 0.3), 6, 8, 6, body); // tail
    px(-1 + Math.round(k * 0.3), 9, 2, 1, '#ff3b30'); // tail light
    px(-5 + Math.round(k * 0.7), 12, 10, 7, ghost ? body : '#1b1e26'); // rider's back
    px(-3 + k, 19, 6, 5, ghost ? body : '#e9e9e9'); // helmet
    px(-3 + k, 21, 6, 1, body); // its stripe
    if (!ghost && Math.floor(t * 20) % 2) px(-1, 1, 2, 1, '#ff9b30'); // exhaust flicker
  }
}

/** The minimap: the lap's outline in a box, with a dot for each racer. */
export function drawMinimap(ctx: CanvasRenderingContext2D, track: GameTrack, x0: number, y0: number, size: number, dots: Array<{ z: number; colour: string }>) {
  const o = track.outline;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [a, b] of o) {
    minX = Math.min(minX, a);
    maxX = Math.max(maxX, a);
    minY = Math.min(minY, b);
    maxY = Math.max(maxY, b);
  }
  const s = (size - 4) / Math.max(1, maxX - minX, maxY - minY);
  const mx = x0 + 2 + (size - 4 - (maxX - minX) * s) / 2;
  const my = y0 + 2 + (size - 4 - (maxY - minY) * s) / 2;
  const at = ([a, b]: [number, number]) => [Math.round(mx + (a - minX) * s), Math.round(my + (maxY - b) * s)] as const;
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(x0, y0, size, size);
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < o.length; i++) {
    const [a, b] = at(o[i]);
    ctx.fillRect(a, b, 1, 1);
  }
  for (const d of dots) {
    const f = (((d.z % track.length) + track.length) % track.length) / track.length;
    const [a, b] = at(o[Math.min(o.length - 1, Math.floor(f * o.length))]);
    ctx.fillStyle = d.colour;
    ctx.fillRect(a - 1, b - 1, 3, 3);
  }
}
