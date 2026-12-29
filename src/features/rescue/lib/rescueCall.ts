/**
 * A rescue call on its way out. A crash is often where there's no signal, so
 * each way it goes (the convoy, the push to crew and riders nearby, Discord)
 * is tried until it has really gone, straight away when the phone is back
 * online, and what the rider is told is only ever what has happened. Lives
 * outside the screens: a call goes on trying whatever the rider is looking at.
 * Imports nothing, so `npm run rescue:check` can play it with made-up signal.
 */
import { useSyncExternalStore } from 'react';

/** `sent`: it went, and someone was there to hear it. `nobody`: it went, with nobody to hear. `failed`: it didn't go. */
export type WayResult = 'sent' | 'nobody' | 'failed';

export interface RescueWay {
  /** Who it reaches, for the rider ("your convoy"). */
  label: string;
  send: () => Promise<WayResult>;
}

export interface RescueCallState {
  /** Labels of the ways that have gone. */
  sent: string[];
  /** Labels of the ways still being tried. */
  waiting: string[];
  /** Everything has been tried and nothing is left waiting. */
  settled: boolean;
}

export const RETRY_MS = [5_000, 10_000, 20_000, 30_000, 60_000] as const;
/** Tried for this long, then left. */
export const GIVE_UP_MS = 60 * 60_000;
/** One try of one way: signal that comes and goes can leave a request hanging. */
export const TRY_MS = 20_000;

export class RescueCall {
  private results: (WayResult | null)[];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private tries = 0;
  private busy = false;
  private again = false;
  private stopped = false;
  private readonly since = Date.now();

  constructor(
    private readonly ways: RescueWay[],
    private readonly onChange: (s: RescueCallState) => void,
  ) {
    this.results = ways.map(() => null);
  }

  get state(): RescueCallState {
    const pick = (f: (r: WayResult | null) => boolean) => this.ways.filter((_, i) => f(this.results[i])).map((w) => w.label);
    const waiting = pick((r) => r === null || r === 'failed');
    return { sent: pick((r) => r === 'sent'), waiting, settled: waiting.length === 0 };
  }

  /** Try everything that hasn't gone. Resolves once each has been tried. */
  async go(): Promise<RescueCallState> {
    if (this.stopped) return this.state;
    if (this.busy) {
      this.again = true;
      return this.state;
    }
    this.busy = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    await Promise.all(
      this.ways.map(async (w, i) => {
        if (this.results[i] === 'sent' || this.results[i] === 'nobody') return;
        let slow: ReturnType<typeof setTimeout> | undefined;
        const result = await Promise.race([
          w.send().catch(() => 'failed' as const),
          new Promise<'failed'>((r) => {
            slow = setTimeout(() => r('failed'), TRY_MS);
          }),
        ]);
        clearTimeout(slow);
        this.results[i] = result;
        // One way through is worth saying at once, not when the slowest has given up.
        if (!this.stopped && result !== 'failed') this.onChange(this.state);
      }),
    );
    this.busy = false;
    const state = this.state;
    if (this.stopped) return state;
    this.onChange(state);
    if (!state.settled && Date.now() - this.since < GIVE_UP_MS) {
      const wait = this.again ? 0 : RETRY_MS[Math.min(this.tries, RETRY_MS.length - 1)];
      this.again = false;
      this.tries++;
      this.timer = setTimeout(() => void this.go(), wait);
    }
    return state;
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

// ── the app's one call ──────────────────────────────────────────────────────

let call: RescueCall | null = null;
let state: RescueCallState | null = null;
let outSince: number | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const online = () => void call?.go();
if (typeof window !== 'undefined') {
  window.addEventListener('online', online);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') online();
  });
}

/** Sends a call (in place of any before it; `needsHelp` false for one calling a rescue off). Resolves when everything has been tried once; it goes on trying after that. */
export function startRescueCall(ways: RescueWay[], onChange?: (s: RescueCallState) => void, needsHelp = true): Promise<RescueCallState> {
  call?.stop();
  state = null;
  outSince = needsHelp ? Date.now() : null;
  const mine = new RescueCall(ways, (s) => {
    if (needsHelp) {
      state = s;
      emit();
    }
    onChange?.(s);
  });
  call = mine;
  return mine.go();
}

export function stopRescueCall() {
  call?.stop();
  call = null;
  state = null;
  outSince = null;
  emit();
}

/** A rescue call went out in the last two hours and hasn't been called off: the ride mustn't pause or end itself (the others are riding to where this phone says it is). */
export const rescueIsOut = () => outSince !== null && Date.now() - outSince < 2 * 60 * 60_000;

export function useRescueCall(): RescueCallState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}
