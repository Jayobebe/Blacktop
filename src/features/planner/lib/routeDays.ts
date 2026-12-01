/**
 * A planned route as days: it splits at every stop a night is spent at. And the link that carries a plan to
 * someone else (all of it is in the link, after the #, so it goes through no server; costs and people stay).
 */
import type { RoutePlan, SavedRoute, SavedRouteEnd } from '@/features/map/lib/savedRoutes';

type Way = Pick<SavedRoute, 'from' | 'via' | 'to' | 'distanceMeters' | 'durationSeconds' | 'dayTotals'>;

export interface RouteDay {
  from: SavedRouteEnd;
  to: SavedRouteEnd;
  /** Stops on the way that day. */
  stops: number;
  meters: number | null;
  seconds: number | null;
  /** Its night's place among the stops after the start (null: the last day). */
  night: number | null;
}

export function routeDays(r: Way): RouteDay[] {
  const via = r.via ?? [];
  const out: RouteDay[] = [];
  let from = r.from;
  let stops = 0;
  const push = (to: SavedRouteEnd, night: number | null) => {
    out.push({ from, to, stops, meters: null, seconds: null, night });
    from = to;
    stops = 0;
  };
  via.forEach((p, i) => {
    if (p.night) push(p, i);
    else stops++;
  });
  push(r.to, null);
  if (out.length === 1) return [{ ...out[0], meters: r.distanceMeters, seconds: r.durationSeconds }];
  return r.dayTotals?.length === out.length ? out.map((d, i) => ({ ...d, meters: r.dayTotals![i][0], seconds: r.dayTotals![i][1] })) : out;
}

/** What's kept about a route beside the way itself. */
export const planOf = (r: SavedRoute): RoutePlan => ({ start: r.start, breaks: r.breaks, breakEvery: r.breakEvery, people: r.people, currency: r.currency, costs: r.costs });

const keyOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function dateOfDay(start: string, n: number): string {
  const [y, m, d] = start.split('-').map(Number);
  return keyOf(new Date(y, m - 1, d + n));
}

/** The route one of whose days is today, with which day. */
export function routeToday(routes: SavedRoute[], today = keyOf(new Date())): { route: SavedRoute; day: number } | null {
  for (const route of routes) {
    if (!route.start) continue;
    const n = routeDays(route).findIndex((_, i) => dateOfDay(route.start!, i) === today);
    if (n >= 0) return { route, day: n };
  }
  return null;
}

// ── The link ──

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
/** [lat, lng, name, a night here (1 / 0, or [phone, website]), then each bend's lat, lng] */
type SharedEnd = [number, number, string, 0 | 1 | [string, string], ...number[]];

export async function planLink(r: Pick<SavedRoute, 'name' | 'from' | 'via' | 'to' | 'start'>, origin: string): Promise<string> {
  const end = (e: SavedRouteEnd): SharedEnd => [
    r5(e.lat),
    r5(e.lng),
    e.name,
    e.night ? (e.night.phone || e.night.website ? [e.night.phone ?? '', e.night.website ?? ''] : 1) : 0,
    ...(e.shape ?? []).flatMap((s) => [r5(s.lat), r5(s.lng)]),
  ];
  const body = JSON.stringify({ v: 1, n: r.name, ...(r.start ? { s: r.start } : {}), p: [r.from, ...(r.via ?? []), r.to].map(end) });
  const packed = new Response(new Blob([body]).stream().pipeThrough(new CompressionStream('deflate-raw')));
  let bin = '';
  new Uint8Array(await packed.arrayBuffer()).forEach((b) => (bin += String.fromCharCode(b)));
  return `${origin}/routes/new#${btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

const text = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
const spot = (lat: unknown, lng: unknown) => typeof lat === 'number' && typeof lng === 'number' && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
const MAX_POINTS = 25;

/** What a link holds, or null when it isn't one. Anyone can write a link, so everything in it is checked. */
export async function readPlanLink(hash: string): Promise<Pick<SavedRoute, 'name' | 'from' | 'via' | 'to' | 'start'> | null> {
  try {
    const raw = hash.replace(/^#/, '');
    if (raw.length < 8 || raw.length > 40_000) return null;
    const bin = atob(raw.replace(/-/g, '+').replace(/_/g, '/'));
    const stream = new Blob([Uint8Array.from(bin, (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const s = JSON.parse(await new Response(stream).text()) as { v?: number; n?: unknown; s?: unknown; p?: unknown };
    if (s?.v !== 1 || !Array.isArray(s.p) || s.p.length < 2 || s.p.length > MAX_POINTS) return null;
    const points = s.p.map((p): SavedRouteEnd | null => {
      if (!Array.isArray(p) || !spot(p[0], p[1])) return null;
      const shape: { lat: number; lng: number }[] = [];
      for (let i = 4; i + 1 < Math.min(p.length, 24); i += 2) if (spot(p[i], p[i + 1])) shape.push({ lat: p[i], lng: p[i + 1] });
      const n = p[3];
      const phone = Array.isArray(n) ? text(n[0], 30) : '';
      // Only a web address is ever opened from a stay, never anything else a link could carry.
      const website = Array.isArray(n) && /^https?:\/\//.test(text(n[1], 200)) ? text(n[1], 200) : '';
      return {
        lat: p[0],
        lng: p[1],
        name: text(p[2], 80),
        ...(shape.length ? { shape } : {}),
        ...(n ? { night: { ...(phone ? { phone } : {}), ...(website ? { website } : {}) } } : {}),
      };
    });
    if (points.some((p) => !p)) return null;
    const good = points as SavedRouteEnd[];
    const start = text(s.s, 10);
    return { name: text(s.n, 60), from: good[0], via: good.slice(1, -1), to: good[good.length - 1], ...(/^\d{4}-\d{2}-\d{2}$/.test(start) ? { start } : {}) };
  } catch {
    return null;
  }
}
