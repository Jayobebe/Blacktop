/**
 * A session's telemetry as short text (the way a ride's track is kept, see
 * ride/lib/trackCodec): about 14 characters a sample against 130 as JSON, so
 * a season of track days fits on the phone instead of two or three sessions.
 */
import { Reader, put } from '@/features/ride/lib/trackCodec';
import type { TelemetrySample } from '../types';

const DEG = 1e7;

/** Null when a sample can't be written this way (no position or time). */
export function packTelemetry(samples: TelemetrySample[]): string | null {
  const lean = samples.some((s) => s.lean != null);
  const g = samples.some((s) => s.g != null);
  const out: string[] = [];
  put(out, (lean ? 1 : 0) + (g ? 2 : 0));
  const was = [0, 0, 0, 0, 0, 0, 0, 0];
  const step = (i: number, v: number) => {
    put(out, v - was[i]);
    was[i] = v;
  };
  for (const s of samples) {
    if (![s.t, s.lat, s.lng].every(Number.isFinite)) return null;
    step(0, Math.round(s.t));
    step(1, Math.round(s.lat * DEG));
    step(2, Math.round(s.lng * DEG));
    step(3, Math.round((Number.isFinite(s.v) ? s.v : 0) * 100));
    step(4, s.lap);
    step(5, Math.round((Number.isFinite(s.d) ? s.d : 0) * 10));
    if (lean) step(6, Math.round((s.lean ?? 0) * 10));
    if (g) step(7, Math.round((s.g ?? 0) * 100));
  }
  return out.join('');
}

export function unpackTelemetry(text: string): TelemetrySample[] {
  const r = new Reader(text);
  const has = r.next();
  const v = [0, 0, 0, 0, 0, 0, 0, 0];
  const out: TelemetrySample[] = [];
  while (!r.done) {
    for (let i = 0; i < 6; i++) v[i] += r.next();
    if (has & 1) v[6] += r.next();
    if (has & 2) v[7] += r.next();
    out.push({ t: v[0], lat: v[1] / DEG, lng: v[2] / DEG, v: v[3] / 100, lap: v[4], d: v[5] / 10, ...(has & 1 ? { lean: v[6] / 10 } : {}), ...(has & 2 ? { g: v[7] / 100 } : {}) });
  }
  return out;
}
