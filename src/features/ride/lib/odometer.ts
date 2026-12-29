/**
 * How far a ride has gone, worked out fix by fix. Imports nothing, so
 * `npm run odometer:check` can play made-up rides through it.
 *
 * The distance is measured from an anchor: the last place that counted. A fix
 * only moves the anchor when it adds to the ride, so:
 * - a phone standing still adds nothing, however much its position wanders;
 * - fixes that come faster than they mean anything (10 Hz) add up properly;
 * - a stretch with no fixes (a tunnel, an iPhone locked in a pocket) counts as
 *   the straight line across it, as long as a vehicle could have covered it.
 */
export const ODOMETER = {
  /** Quicker than this between two counted places is GPS jumping, not riding. */
  maxMph: 200,
  /** Worse than this and the fix is left out: the next good one covers the ground. */
  maxAccuracyM: 100,
  /** Fixes closer together than this wait for the next. */
  minGapMs: 400,
  /** No fix for longer than this: wherever the phone is now, it wasn't ridden there as part of this. */
  maxGapMs: 45 * 60_000,
  /** The phone's own speed under this is standing still. */
  restMph: 1,
  /** With no speed from the phone: how far the position has to move before it's a move, at least and at most. */
  wobbleM: [25, 50],
  /** With the phone's speed, but slow (under `slowMph`): shorter steps than this are mostly wobble, so they're saved up. */
  slowStepM: 8,
  slowMph: 20,
} as const;

export interface OdometerFix {
  lat: number;
  lng: number;
  /** ms */
  t: number;
  /** The phone's own speed, mph; null when it gives none. */
  deviceMph: number | null;
  /** metres */
  accuracy: number | null;
}

const MILE_M = 1609.344;

function metres(aLat: number, aLng: number, bLat: number, bLng: number) {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export class Odometer {
  private anchor: { lat: number; lng: number; t: number } | null = null;
  /** When the last usable fix came, counted or not. */
  private heardAt = 0;

  /** Start again from the next fix (a new ride, or one resumed after a pause). */
  reset(from: { lat: number; lng: number; t: number } | null = null) {
    this.anchor = from;
    this.heardAt = from?.t ?? 0;
  }

  /** Miles this fix adds to the ride. */
  add(fix: OdometerFix): number {
    if (fix.accuracy != null && fix.accuracy > ODOMETER.maxAccuracyM) return 0;
    const here = { lat: fix.lat, lng: fix.lng, t: fix.t };
    const from = this.anchor;
    if (!from || fix.t < from.t || fix.t - this.heardAt > ODOMETER.maxGapMs) {
      this.anchor = here;
      this.heardAt = fix.t;
      return 0;
    }
    const gap = fix.t - this.heardAt;
    if (gap < ODOMETER.minGapMs) return 0;
    this.heardAt = fix.t;
    const m = metres(from.lat, from.lng, fix.lat, fix.lng);
    const wobble = Math.min(ODOMETER.wobbleM[1], Math.max(ODOMETER.wobbleM[0], (fix.accuracy ?? 0) * 2));
    if (fix.deviceMph != null) {
      // Standing still by the phone's own speed: only a real move while no fixes came counts (a tunnel ending at lights).
      if (fix.deviceMph < ODOMETER.restMph && !(gap > 10_000 && m > wobble * 2)) return 0;
      if (fix.deviceMph < ODOMETER.slowMph && m < ODOMETER.slowStepM) return 0;
    } else if (m < wobble) return 0;
    // Judged over the time since the last fix heard: the anchor may be minutes old after a stop, which would let a jump through.
    const mph = m / MILE_M / (Math.max(gap, ODOMETER.minGapMs) / 3_600_000);
    const slack = wobble / MILE_M / (Math.max(gap, ODOMETER.minGapMs) / 3_600_000);
    if (mph > ODOMETER.maxMph + slack) {
      // Wherever this is, the way there isn't counted; carry on from here (or the ride would never add up again).
      this.anchor = here;
      return 0;
    }
    this.anchor = here;
    return m / MILE_M;
  }
}
