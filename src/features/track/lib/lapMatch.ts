import type { LatLng, TelemetrySample } from '../types';
import { crossingTime, metres, toLocal } from './geometry';

/**
 * One lap held up against another by where on the track the rider is, not by
 * how far they've ridden: distance ridden drifts with GPS wobble and the line
 * taken (a wide line is metres longer), and at 40 m/s every 40 m of drift
 * read as a second won or lost that never was.
 */
export class LapReference {
  /** The lap's samples with one either side, so its first and last metres are covered. */
  private readonly pts: TelemetrySample[];
  /** Metres round the lap at each point (negative before the line). */
  private readonly d: number[] = [];
  readonly length: number;

  constructor(all: TelemetrySample[], readonly startT: number, readonly endT: number) {
    let a = all.findIndex((s) => s.t >= startT);
    if (a < 0) a = all.length;
    let b = a;
    while (b < all.length && all[b].t <= endT) b++;
    this.pts = all.slice(Math.max(0, a - 1), b + 1);
    let d = 0;
    this.pts.forEach((p, i) => {
      if (i) d += metres(this.pts[i - 1], p);
      this.d.push(d);
    });
    // Zero is the lap's own line crossing, part-way through the first step.
    const zero = this.distanceAtTime(startT);
    this.d = this.d.map((x) => x - zero);
    this.length = Math.max(0, this.distanceAtTime(endT));
  }

  get usable() {
    return this.pts.length > 2 && this.length > 0;
  }

  private distanceAtTime(t: number): number {
    const { pts, d } = this;
    if (!pts.length) return 0;
    if (t <= pts[0].t) return d[0];
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].t >= t) return d[i - 1] + ((t - pts[i - 1].t) / Math.max(1, pts[i].t - pts[i - 1].t)) * (d[i] - d[i - 1]);
    }
    return d[d.length - 1];
  }

  /**
   * Where this place is on the reference lap: its distance round it and the
   * time it was reached (ms from the lap's start). `about` is roughly how far
   * round (another part of the track can pass close by); `from` is the place
   * just before, for the way the rider's going. Null when they're nowhere near it.
   */
  place(pos: LatLng, about: number, from?: LatLng | null): { d: number; ms: number } | null {
    const { pts, d } = this;
    const reach = 80 + Math.abs(about) * 0.06;
    const heading = from ? toLocal(pos, from) : null;
    const moving = !!heading && Math.hypot(heading.x, heading.y) > 2;
    let best: { off: number; i: number; f: number } | null = null;
    for (let i = 1; i < pts.length; i++) {
      if (d[i] < about - reach) continue;
      if (d[i - 1] > about + reach) break;
      const ab = toLocal(pts[i], pts[i - 1]);
      const len2 = ab.x * ab.x + ab.y * ab.y;
      if (len2 < 0.01) continue;
      if (moving && heading!.x * ab.x + heading!.y * ab.y < 0) continue;
      const p = toLocal(pos, pts[i - 1]);
      const f = Math.max(0, Math.min(1, (p.x * ab.x + p.y * ab.y) / len2));
      const off = Math.hypot(p.x - ab.x * f, p.y - ab.y * f);
      if (!best || off < best.off) best = { off, i, f };
    }
    if (!best || best.off > 60) return null;
    const a = pts[best.i - 1];
    const b = pts[best.i];
    const seg = d[best.i] - d[best.i - 1];
    // Between two fixes the speed changed from one's to the other's: at one fix a second that's worth tenths.
    const t = crossingTime(a.t, b.t, best.f, seg, a.v || null, b.v || null);
    return { d: d[best.i - 1] + seg * best.f, ms: t - this.startT };
  }
}

/** A lap's samples placed on another's: each with the distance round the reference and the gap to it (ms, + = behind). */
export function alignLap(samples: TelemetrySample[], startT: number, reference: LapReference): Array<TelemetrySample & { gap: number }> {
  const out: Array<TelemetrySample & { gap: number }> = [];
  let shift = 0;
  samples.forEach((s, i) => {
    const at = reference.place(s, s.d + shift, samples[i - 1]);
    if (!at) return;
    shift = at.d - s.d;
    if (at.d < 0 || at.d > reference.length) return;
    // Never backwards: the traces are drawn against distance.
    if (out.length && at.d <= out[out.length - 1].d) return;
    out.push({ ...s, d: at.d, gap: s.t - startT - at.ms });
  });
  return out;
}
