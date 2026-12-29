/**
 * Follow my ride: what goes from the rider's phone to the page their family has open, and how the link's
 * state moves. Imports nothing, so `npm run follow:check` runs it in Node. The page reads what arrives as data
 * from a stranger: `cleanUpdate` keeps only the fields it knows, in range. There's no speed in it, on purpose.
 */
export type FollowStatus = 'live' | 'help' | 'ended' | 'arrived';

export interface FollowMate {
  /** A number for this link only, never an account id. */
  i: number;
  name: string;
  color: string;
  lat: number;
  lng: number;
  heading: number | null;
}
export interface FollowUpdate {
  lat: number;
  lng: number;
  heading: number | null;
  paused: boolean;
  color: string;
  /** Miles so far. */
  distance: number;
  /** Where to, when a route is set. */
  to: string | null;
  /** When they'll be there (ms), while guided. */
  eta: number | null;
  /** Riders in the convoy, this one included. */
  riders: number;
  /** The ones who said they may be shown. */
  mates: FollowMate[];
}

const num = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const turn = (v: unknown) => num(v, 0, 360);

export function cleanUpdate(raw: unknown, now = Date.now()): FollowUpdate | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const lat = num(r.lat, -90, 90);
  const lng = num(r.lng, -180, 180);
  if (lat === null || lng === null) return null;
  const mates: FollowMate[] = [];
  for (const m of Array.isArray(r.mates) ? r.mates.slice(0, 40) : []) {
    if (!m || typeof m !== 'object') continue;
    const [i, la, ln] = [num(m.i, 0, 9999), num(m.lat, -90, 90), num(m.lng, -180, 180)];
    if (i === null || la === null || ln === null) continue;
    mates.push({ i, name: text(m.name, 40), color: text(m.color, 20), lat: la, lng: ln, heading: turn(m.heading) });
  }
  return {
    lat,
    lng,
    heading: turn(r.heading),
    paused: r.paused === true,
    color: text(r.color, 20),
    distance: num(r.distance, 0, 20_000) ?? 0,
    to: text(r.to, 80) || null,
    eta: num(r.eta, now - 3_600_000, now + 2 * 86_400_000),
    riders: Math.round(num(r.riders, 1, 500) ?? 1),
    mates,
  };
}

/** The link as the rider's phone keeps it. */
export interface FollowLink {
  id: string;
  expiresAt: number;
  status: FollowStatus;
  /** When it came to be so. */
  at: number;
  /** What the server has been told. */
  told: FollowStatus;
  /** The ride it's for has set off. */
  rode: boolean;
  /** A rescue call has been out while the app has been open: only then does its going away mean anything. */
  heardRescue?: boolean;
}

/**
 * Where the link stands now. A ride that ends is "ended", never "arrived": that's the rider's own word (the
 * wrap-up card). A rescue call turns it to "help", also just after the ride has ended (an unanswered crash check
 * ends a solo ride itself), and it stays so until the call is taken back while the app is open: an app that was
 * closed has forgotten the call, which doesn't mean anyone's all right.
 */
export function nextLink(l: FollowLink, now: number, ride: { active: boolean; rescue: boolean }): FollowLink {
  const to = (status: FollowStatus, more: Partial<FollowLink> = {}) => ({ ...l, status, at: now, ...more });
  if (ride.rescue && l.status !== 'arrived') {
    if (l.status !== 'help') return ride.active || l.rode ? to('help', { rode: true, heardRescue: true }) : l;
    return l.heardRescue ? l : { ...l, heardRescue: true };
  }
  if (l.status === 'help') {
    if (!l.heardRescue || now - l.at > 110 * 60_000) return l;
    return to(ride.active ? 'live' : 'ended', { heardRescue: false });
  }
  if (l.status !== 'live') return l;
  if (ride.active) return l.rode ? l : { ...l, rode: true };
  return l.rode ? to('ended') : l;
}

/** Still being sent to. */
export const isGoing = (l: FollowLink | null, now = Date.now()): boolean => !!l && (l.status === 'live' || l.status === 'help') && now < l.expiresAt;
