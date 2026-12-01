/**
 * When to suggest a break: after so long riding without a proper stop, sooner late in a long
 * day. A stop of ten minutes or more is a break; traffic lights and fuel aren't. Riding time is counted
 * from the ride's own clock, so a phone that sleeps can't inflate it. Imports nothing (npm run planner:check).
 */
export const BREAK_MS = 10 * 60_000;
/** Past this much riding in a day, breaks come at two thirds of the time. */
export const LONG_DAY_MS = 5 * 3_600_000;
const AGAIN_MS = 25 * 60_000;
const SNOOZE_MS = 20 * 60_000;
const MOVING_MPH = 5;
/** A gap between readings longer than this says nothing about what was going on in it. */
const GAP_MS = 60_000;

export class BreakWatch {
  private last: number | null = null;
  private stoppedSince: number | null = null;
  /** Riding since the last break, and today in all (ms). */
  since = 0;
  today = 0;
  private quietUntil = 0;

  constructor(public everyMs: number) {}

  /** A reading of the ride: true when a break is due now. */
  feed(now: number, mph: number): boolean {
    const gap = this.last == null ? 0 : now - this.last;
    this.last = now;
    const moving = mph >= MOVING_MPH;
    if (gap > GAP_MS) {
      // The app was away. Long enough to have been a break, it was one if they're not in the middle of riding now.
      if (gap >= BREAK_MS && !moving) this.rest();
      this.stoppedSince = moving ? null : now - gap;
      return false;
    }
    if (moving) {
      this.stoppedSince = null;
      if (gap > 0) {
        this.since += gap;
        this.today += gap;
      }
    } else {
      this.stoppedSince ??= now;
      if (now - this.stoppedSince >= BREAK_MS) this.rest();
    }
    if (!moving || now < this.quietUntil) return false;
    const every = this.today >= LONG_DAY_MS ? (this.everyMs * 2) / 3 : this.everyMs;
    if (this.since < every) return false;
    this.quietUntil = now + AGAIN_MS;
    return true;
  }

  private rest() {
    this.since = 0;
    this.quietUntil = 0;
  }

  /** A break the rider took between rides. */
  rode(gapMs: number) {
    if (gapMs >= BREAK_MS) this.rest();
    this.last = null;
    this.stoppedSince = null;
  }

  snooze(now: number) {
    this.quietUntil = now + SNOOZE_MS;
  }

  newDay() {
    this.today = 0;
    this.rest();
  }
}
