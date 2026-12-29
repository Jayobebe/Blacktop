/**
 * Where a guided route is cut so none of it shows behind the rider (imports nothing: `npm run pins:check`).
 *
 * The cut goes by the pin as it's drawn, which runs ahead of the last GPS fix: cut at the fix, and only every
 * 15 m, a tail of road already ridden always showed behind the pin (until 2026-12-29). A long line is too much
 * to hand the map ten times a second, so it's in two pieces: `near`, the next kilometre or so, short enough to
 * cut as the pin moves, and `far`, the rest, which changes once a kilometre.
 */
export type LngLat = [number, number];

const M = 111_320;
const NEAR_M = 1200;
/** The join is moved on when the pin is this near it. */
const REACH_M = 350;
/** Further from the line than this the rider isn't on it: the cut stays where it was. */
const ON_LINE_M = 45;
/** The guidance and the pin disagree by more than this: the guidance knows (a new route, the map just opened). */
const LOST_M = 150;

export class RouteCut {
  private pts: LngLat[] = [];
  private cum: number[] = [];
  private along = 0;
  private join = 0;

  set(pts: LngLat[]) {
    this.pts = pts;
    this.cum = [0];
    for (let i = 1; i < pts.length; i++) this.cum[i] = this.cum[i - 1] + dist(pts[i - 1], pts[i]);
    this.along = 0;
    this.join = 0;
  }

  get length() {
    return this.cum[this.cum.length - 1] ?? 0;
  }

  /**
   * The line with the pin at `at`, cut `lead` metres in front of it. `anchor` is how far along the guidance has
   * the rider (metres), which keeps a road the route uses twice from being cut at the wrong pass. `far` is null
   * while it's as it was; nothing at all is returned when nothing is to change.
   */
  at(at: { lat: number; lng: number }, anchor: number | null, lead: number): { near: LngLat[]; far: LngLat[] | null } | null {
    if (this.pts.length < 2) return null;
    if (anchor != null && Math.abs(anchor - this.along) > LOST_M) {
      this.along = anchor;
      this.join = 0;
    }
    const p: LngLat = [at.lng, at.lat];
    const kx = M * Math.cos((at.lat * Math.PI) / 180);
    let best = Infinity;
    let found: number | null = null;
    for (let i = Math.max(1, this.after(this.along - 60)); i < this.pts.length && this.cum[i - 1] <= this.along + 400; i++) {
      const [a, b] = [this.pts[i - 1], this.pts[i]];
      const [ax, ay, bx, by] = [(a[0] - p[0]) * kx, (a[1] - p[1]) * M, (b[0] - p[0]) * kx, (b[1] - p[1]) * M];
      const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const k = l2 ? Math.max(0, Math.min(1, (-ax * (bx - ax) - ay * (by - ay)) / l2)) : 0;
      const d = Math.hypot(ax + (bx - ax) * k, ay + (by - ay) * k);
      const m = this.cum[i - 1] + (this.cum[i] - this.cum[i - 1]) * k;
      // The nearest, and of two passes of the same road (a hairpin, out and back) the one the rider is on.
      const cost = d + Math.abs(m - this.along) * 0.1;
      if (d <= ON_LINE_M && cost < best) {
        best = cost;
        found = m;
      }
    }
    if (found == null && this.join) return null;
    // Ridden is ridden: the line never grows back behind the pin.
    if (found != null) this.along = Math.max(this.along, found);
    let far: LngLat[] | null = null;
    if (!this.join || (this.join < this.length && this.join - this.along < REACH_M)) {
      this.join = Math.min(this.length, this.along + NEAR_M);
      // Joined part-way along a straight, never on a bend, so the two ends meet square.
      if (this.join < this.length) {
        const i = this.after(this.join);
        this.join = (this.cum[i - 1] + this.cum[i]) / 2;
      }
      far = this.join < this.length ? this.slice(this.join, this.length) : [];
    }
    return { near: this.slice(Math.min(this.length, this.along + lead), this.join), far };
  }

  /** The first point past a distance. */
  private after(m: number): number {
    let lo = 0;
    let hi = this.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.cum[mid] > m) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }

  private point(m: number): LngLat {
    const i = Math.max(1, this.after(m));
    const len = this.cum[i] - this.cum[i - 1];
    const k = len ? Math.max(0, Math.min(1, (m - this.cum[i - 1]) / len)) : 0;
    const [a, b] = [this.pts[i - 1], this.pts[i]];
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  }

  private slice(from: number, to: number): LngLat[] {
    if (to - from < 0.5) return [];
    const out = [this.point(from)];
    for (let i = this.after(from); i < this.pts.length && this.cum[i] < to; i++) out.push(this.pts[i]);
    out.push(this.point(to));
    return out;
  }
}

function dist(a: LngLat, b: LngLat) {
  return Math.hypot((a[0] - b[0]) * M * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * M);
}
