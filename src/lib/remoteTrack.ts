/**
 * Where to draw another rider between the updates their phone sends (imports nothing).
 *
 * Updates come every two to six seconds. Easing a pin to each one made it surge and stop, surge and
 * stop, seconds behind the rider. This carries them on from the last update at their own speed: along
 * the route when they're on it, else the way they're heading, slowing as they were slowing. The pin
 * chases that point, so a new update bends its path instead of jumping it, and a pin that got ahead
 * of a rider who braked waits for them rather than rolling backwards.
 */
export type Spot = { lat: number; lng: number };
export interface Heard extends Spot {
  /** m/s, when their phone says. */
  speed?: number | null;
  /** Degrees from north, when their phone says. */
  heading?: number | null;
  /** When it was heard (ms). The same time again is the same update. */
  at: number;
}

const M_PER_DEG = 111_320;
/** Carried on this long after an update at full speed, then eased to a stop over the next while. */
const CARRY_S = 5;
const FADE_S = 2;
/** Under this (m/s, about 2 mph) they're stopped, and an update this near is GPS wander. */
const STOPPED_MS = 0.9;
const HOLD_M = 12;
/** A lost signal coming back, or the app coming back from the background: just go there. */
const JUMP_M = 3000;
const JUMP_S = 1;
/** On the route when this near it and going its way. */
const ROUTE_M = 25;
const TAU = 1.2;
/** The pin has weight: its speed eases to what's asked of it, so an update landing never jolts it. */
const WEIGHT = 0.35;

export class RemoteTrack {
  private base: Heard | null = null;
  private speed = 0;
  private accel = 0;
  /** Unit vector east / north of the way they're going. */
  private dir: [number, number] | null = null;
  private drawn: Spot | null = null;
  private vE = 0;
  private vN = 0;
  private lastStep = 0;
  private route: [number, number][] | null = null;
  /** Where on the route they are: the segment, and metres along it. */
  private on: { i: number; m: number } | null = null;

  /** The line the convoy is riding, [lng, lat]. */
  setRoute(line: [number, number][] | null) {
    if (line === this.route) return;
    this.route = line && line.length > 1 ? line : null;
    this.match();
  }

  /** An update. False when it's one already had. */
  heard(u: Heard): boolean {
    const prev = this.base;
    if (prev && u.at <= prev.at) return false;
    const gap = prev ? (u.at - prev.at) / 1000 : 0;
    const said = u.speed != null && Number.isFinite(u.speed) ? Math.max(0, u.speed) : null;
    if (prev && (said ?? this.speed) < STOPPED_MS) {
      const [e, n] = between(prev, u);
      if (Math.hypot(e, n) < HOLD_M) {
        this.speed = this.accel = 0;
        this.base = { ...u, lat: prev.lat, lng: prev.lng };
        return true;
      }
    }
    let speed = said ?? 0;
    if (prev && gap > 0.3 && gap < 12) {
      const [e, n] = between(prev, u);
      const d = Math.hypot(e, n);
      if (said == null) speed = d / gap;
      if (d > 4) this.dir = [e / d, n / d];
      this.accel = Math.max(-5, Math.min(1.5, (speed - this.speed) / gap));
    } else this.accel = 0;
    if (u.heading != null && Number.isFinite(u.heading)) {
      const r = (u.heading * Math.PI) / 180;
      this.dir = [Math.sin(r), Math.cos(r)];
    }
    this.speed = speed;
    this.base = u;
    this.match();
    return true;
  }

  get latest(): Spot | null {
    return this.base;
  }

  /** The way the pin should face now (degrees from north), null when stopped. */
  heading(now: number): number | null {
    if (!this.base || this.speedAt(now) < 2.7) return null;
    const d = this.target(now).dir;
    return d ? ((Math.atan2(d[0], d[1]) * 180) / Math.PI + 360) % 360 : null;
  }

  /** Move on to `now`: where to draw them. */
  step(now: number): Spot | null {
    if (!this.base) return null;
    const dt = this.lastStep ? (now - this.lastStep) / 1000 : 0;
    this.lastStep = now;
    const { spot, dir } = this.target(now);
    if (!this.drawn || dt > JUMP_S) return this.put(spot, dir, now);
    const [eE, eN] = between(this.drawn, spot);
    if (Math.hypot(eE, eN) > JUMP_M) return this.put(spot, dir, now);
    if (dt <= 0) return this.drawn;
    const v = this.speedAt(now);
    let vE = eE / TAU + (dir ? dir[0] * v : 0);
    let vN = eN / TAU + (dir ? dir[1] * v : 0);
    const forward = dir ? vE * dir[0] + vN * dir[1] : 0;
    if (dir && v > STOPPED_MS && forward < 0) {
      vE -= forward * dir[0];
      vN -= forward * dir[1];
    }
    const k = 1 - Math.exp(-dt / WEIGHT);
    this.vE += (vE - this.vE) * k;
    this.vN += (vN - this.vN) * k;
    return (this.drawn = offset(this.drawn, this.vE * dt, this.vN * dt));
  }

  /** Straight there, already moving as they are. */
  private put(spot: Spot, dir: [number, number] | null, now: number): Spot {
    const v = this.speedAt(now);
    this.vE = dir ? dir[0] * v : 0;
    this.vN = dir ? dir[1] * v : 0;
    return (this.drawn = spot);
  }

  /** Nothing left to move. */
  settled(now: number): boolean {
    if (!this.base || !this.drawn) return true;
    if (this.speedAt(now) > 0.05 || Math.hypot(this.vE, this.vN) > 0.2) return false;
    const [e, n] = between(this.drawn, this.target(now).spot);
    return Math.hypot(e, n) < 0.3;
  }

  private speedAt(now: number): number {
    if (!this.base || this.speed < STOPPED_MS) return 0;
    const t = Math.max(0, (now - this.base.at) / 1000);
    const v = Math.max(0, this.speed + this.accel * Math.min(t, 3));
    return t <= CARRY_S ? v : v * Math.max(0, 1 - (t - CARRY_S) / FADE_S);
  }

  /** Metres gone since the update. */
  private gone(now: number): number {
    if (!this.base || this.speed < STOPPED_MS) return 0;
    const t = Math.min(CARRY_S + FADE_S, Math.max(0, (now - this.base.at) / 1000));
    let d = 0;
    // The speed is a line in pieces: a few steps of it are as good as exact.
    const n = Math.ceil(t / 0.25);
    for (let i = 0; i < n; i++) d += (this.speedAt(this.base.at + ((i + 0.5) / n) * t * 1000) * t) / n;
    return d;
  }

  private target(now: number): { spot: Spot; dir: [number, number] | null } {
    const base = this.base!;
    const d = this.gone(now);
    const line = this.route;
    if (this.on && line) {
      let { i, m } = this.on;
      m += d;
      for (; i < line.length - 1; i++) {
        const a = { lng: line[i][0], lat: line[i][1] };
        const [e, n] = between(a, { lng: line[i + 1][0], lat: line[i + 1][1] });
        const len = Math.hypot(e, n);
        if (len > 0 && (m <= len || i === line.length - 2)) {
          const f = Math.min(m, len);
          return { spot: offset(a, (e / len) * f, (n / len) * f), dir: [e / len, n / len] };
        }
        m -= len;
      }
    }
    return { spot: this.dir ? offset(base, this.dir[0] * d, this.dir[1] * d) : base, dir: this.dir };
  }

  private match() {
    this.on = null;
    const line = this.route;
    if (!line || !this.base) return;
    let best = ROUTE_M;
    for (let i = 0; i < line.length - 1; i++) {
      const a = { lng: line[i][0], lat: line[i][1] };
      const [pE, pN] = between(a, this.base);
      const [e, n] = between(a, { lng: line[i + 1][0], lat: line[i + 1][1] });
      const len = Math.hypot(e, n);
      if (!len) continue;
      const m = Math.max(0, Math.min(len, (pE * e + pN * n) / len));
      const off = Math.hypot(pE - (e / len) * m, pN - (n / len) * m);
      if (off >= best) continue;
      if (this.dir && (this.dir[0] * e + this.dir[1] * n) / len < 0.5) continue;
      best = off;
      this.on = { i, m };
    }
  }
}

function between(a: Spot, b: Spot): [number, number] {
  return [(b.lng - a.lng) * M_PER_DEG * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180), (b.lat - a.lat) * M_PER_DEG];
}

function offset(p: Spot, e: number, n: number): Spot {
  return { lat: p.lat + n / M_PER_DEG, lng: p.lng + e / (M_PER_DEG * Math.cos((p.lat * Math.PI) / 180)) };
}
