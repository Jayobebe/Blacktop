import { useSyncExternalStore } from 'react';
import { findClimbs, summarise } from './climbs';
import type { RideSession, RideStats } from '@/types/blacktop';
import type { ArcadeScores } from '@/features/arcade/types';
import type { Bike } from '@/features/garage/types';
import type { SharedCardPayload } from '@/features/cards/lib/cardCodec';
import { DEMO_BIKE as DEMO_BIKE_PICTURE } from '@/lib/pictures';
import { demoTrackData } from '@/lib/demoTrack';
import { tr } from '@/lib/i18n';
import { ENVELOPE_BINS } from '@/lib/gForceVector';
import type { SavedRoute } from '@/features/map/lib/savedRoutes';
import type { Trip } from '@/features/ride/lib/trips';
import type { InboxItem } from '@/lib/inbox';

/** Local mirrors of CollectedCard / SpectreCard so demoMode stays leaf-level (no cycle). */
type CollectedCard = SharedCardPayload & { collectedAt: number; key: string; img?: string };
type SpectreCard = {
  key: string;
  card: SharedCardPayload;
  img?: string;
  setterName: string;
  track?: string;
  timeSec: number;
  targetSec: number;
  earnedAt: number;
power?: 'reroll' | 'heal' | 'boost' | 'flip'; };

/**
 * Demo-mode store. When enabled, read-only overrides are surfaced for:
 *  - profile name
 *  - ride stats
 *  - arcade high scores
 *  - garage (demo bike), ride history (incl. starred rides and time-attack
 *    receipts) and the card vault (collected + Spectre cards)
 *  - "active riders" count on the World globe (fluctuates 12-47)
 *  - a friction-circle G trace on every demo ride
 *  - hazard reports around wherever the map looks (hazardStore)
 *  - an Enterprise workspace in Home's deck (enterprise/useEnterprise)
 *
 * Real user data is never written or overwritten — toggling off restores
 * personal data exactly as it was.
 */

const LS_KEY = 'blacktop_demo_mode';

export const DEMO_NAME = 'Demo Rider';

export const DEMO_STATS: RideStats = {
  totalRides: 47,
  totalDistance: 1234, // miles
  totalDuration: 89 * 3600 + 12 * 60, // ~89h 12m
  personalTopSpeed: 142,
  personalMaxGForce: 1.6,
  personalMaxLean: 47,
  averageRideLength: 1234 / 47,
  convoyRides: 18,
  badges: { speedDemon: 12, journeyman: 9, fallback: 4 },
};

/**
 * Deterministically build 47 demo rides whose aggregate stats match DEMO_STATS:
 *   47 rides | 1234 mi | 89h12m | 18 convoy | top 142 mph | max 1.6 G
 *   badges: 12 speed-demon, 9 journeyman, 4 fallback
 *
 * No GPS / lean / G samples — RideDetail tolerates empty arrays.
 */

/**
 * A plausible friction-circle trace for a demo ride: cornering G from the
 * ride's lean (tan of the lean angle, as the live meter does for bikes), hard
 * braking up top, softer drive out of corners below, with trail-braking
 * rounding the shape between them.
 */
function demoGTrace(i: number, leanLeft: number, leanRight: number) {
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const max = {
    left: r2(Math.tan((leanLeft * Math.PI) / 180)),
    right: r2(Math.tan((leanRight * Math.PI) / 180)),
    brake: r2(0.72 + 0.34 * Math.abs(Math.sin(i * 1.7))),
    accel: r2(0.36 + 0.2 * Math.abs(Math.cos(i * 0.9))),
  };
  const envelope = Array.from({ length: ENVELOPE_BINS }, (_, b) => {
    const th = (b / ENVELOPE_BINS) * Math.PI * 2; // 0 = braking (up), clockwise
    const lat = Math.sin(th) >= 0 ? max.right : max.left;
    const lon = Math.cos(th) >= 0 ? max.brake : max.accel;
    const p = 1.7;
    const r = 1 / Math.pow(Math.pow(Math.abs(Math.sin(th)) / lat, p) + Math.pow(Math.abs(Math.cos(th)) / lon, p), 1 / p);
    const jitter = 0.94 + 0.06 * Math.sin(b * 2.3 + i);
    return r2(r * jitter);
  });
  return { gEnvelope: envelope, gMax: max };
}

function buildDemoRides(): RideSession[] {
  const COUNT = 47;
  const TARGET_DISTANCE = 1234;
  const TARGET_DURATION = 89 * 3600 + 12 * 60;
  const TOP_SPEED = 142;
  const TOP_G = 1.6;

  // 18 convoy rides spaced evenly across the 47.
  const convoySet = new Set<number>();
  for (let i = 0; i < 18; i++) convoySet.add(Math.floor((i * COUNT) / 18));
  const convoyIndices = [...convoySet].sort((a, b) => a - b);

  // Distribute 25 badge instances across the 18 convoy rides.
  const badgePool: ('speed-demon' | 'journeyman' | 'fallback')[] = [
    ...Array(12).fill('speed-demon'),
    ...Array(9).fill('journeyman'),
    ...Array(4).fill('fallback'),
  ];
  const ridesBadges: Record<number, ('speed-demon' | 'journeyman' | 'fallback')[]> = {};
  badgePool.forEach((badge, i) => {
    const rideIdx = convoyIndices[i % convoyIndices.length];
    (ridesBadges[rideIdx] ||= []).push(badge);
  });

  // Sinusoidal raw distances → scale to exact total.
  const raw: number[] = [];
  for (let i = 0; i < COUNT; i++) {
    raw.push(26 + 18 * Math.sin(i * 0.7) + 6 * Math.cos(i * 1.3));
  }
  const lifted = raw.map(v => v - Math.min(...raw) + 6);
  const liftedSum = lifted.reduce((s, v) => s + v, 0);
  const distances = lifted.map(v => (v / liftedSum) * TARGET_DISTANCE);

  // Durations via varying avg speed; scale to exact total.
  const rawDur = distances.map((d, i) => {
    const avg = 18 + 14 * ((Math.sin(i * 0.9) + 1) / 2);
    return (d / avg) * 3600;
  });
  const durSum = rawDur.reduce((s, v) => s + v, 0);
  const durations = rawDur.map(v => (v / durSum) * TARGET_DURATION);

  const now = Date.now();
  const DAY = 86_400_000;
  const rides: RideSession[] = [];
  for (let i = 0; i < COUNT; i++) {
    const distance = Math.round(distances[i] * 10) / 10;
    const duration = Math.round(durations[i]);
    const averageSpeed = Math.round((distance / (duration / 3600)) * 10) / 10;
    const maxSpeed = i === 0 ? TOP_SPEED : Math.min(135, Math.round(averageSpeed * 1.9 + 10));
    const maxGForce = i === 0 ? TOP_G : Math.round((0.8 + 0.4 * Math.abs(Math.sin(i))) * 100) / 100;
    const startedAt = new Date(now - (i + 1) * (DAY * 0.95)).toISOString();
    const endedAt = new Date(new Date(startedAt).getTime() + duration * 1000).toISOString();
    const isConvoyRide = convoySet.has(i);
    rides.push({
      id: `demo-ride-${i.toString().padStart(2, '0')}`,
      startedAt,
      endedAt,
      isConvoyRide,
      distance,
      duration,
      averageSpeed,
      maxSpeed,
      maxLeanLeft: Math.round(20 + 25 * Math.abs(Math.sin(i * 1.1))),
      maxLeanRight: Math.round(20 + 25 * Math.abs(Math.cos(i * 1.1))),
      maxGForce,
      gpsPoints: [],
      earnedBadges: isConvoyRide ? ridesBadges[i] : undefined,
      elevation: demoElevation(i, distance),
      ...demoGTrace(i, Math.round(20 + 25 * Math.abs(Math.sin(i * 1.1))), Math.round(20 + 25 * Math.abs(Math.cos(i * 1.1)))),
    });
  }
  // A Track Day session (prints on pink stock and opens the demo session);
  // ride 9 is a solo ride nothing else claims.
  const { session, receipt } = demoTrackData();
  const lapDistance = session.laps.reduce((a, l) => a + l.distance, 0) / 1609.344;
  const lapDuration = (session.endedAt - session.startedAt) / 1000;
  rides[9] = {
    ...rides[9],
    name: 'Track day',
    track: receipt,
    startedAt: new Date(session.startedAt).toISOString(),
    endedAt: new Date(session.endedAt).toISOString(),
    distance: Math.round(lapDistance * 10) / 10,
    duration: Math.round(lapDuration),
    averageSpeed: Math.round((lapDistance / (lapDuration / 3600)) * 10) / 10,
    maxSpeed: Math.round(Math.max(...session.laps.map((l) => l.maxSpeed)) * 2.23694),
  };
  return rides;
}

/** Made-up heights for a demo ride's receipt (ride/lib/rideHeights does it from the tiles for real rides). */
function demoElevation(i: number, miles: number): RideSession['elevation'] {
  const n = 200;
  const base = 40 + ((i * 37) % 160);
  const hill = 80 + ((i * 53) % 260);
  const ele = Array.from({ length: n }, (_, k) => {
    const t = k / (n - 1);
    return Math.round(base + hill * Math.max(0, Math.sin(Math.PI * (t * (1.3 + (i % 3) * 0.4) + i * 0.7))) + 25 * Math.sin(t * 19 + i) + 12 * Math.sin(t * 47 + i * 2));
  });
  const p = { step: Math.round(((miles * 1609.344) / (n - 1)) * 10) / 10, ele };
  const s = summarise(p)!;
  return { ...p, ...s, climbs: findClimbs(p, false).filter((c) => c.kind === 'climb').length };
}

export const DEMO_RIDES: RideSession[] = buildDemoRides();



// Demo bike — pixel-art Streetfighter image (background removed).
const DEMO_BIKE_HERO = DEMO_BIKE_PICTURE;

export const DEMO_BIKE_ID = 'demo-bike-01';

export const DEMO_BIKE: Bike = {
  id: DEMO_BIKE_ID,
  name: 'V4 Ducati',
  makeModel: 'Ducati Streetfighter V4',
  createdAt: Date.now() - 365 * 86_400_000,
  photos: { hero: DEMO_BIKE_HERO },
  baseOdometerKm: 4200,
  maintenance: [
    // Odometer includes the previous keeper's logbook (~9,260 km), so services sit near it.
    { id: 'demo-m-1', name: 'Chain lube', intervalKm: 500, lastServiceKm: 8930 },
    { id: 'demo-m-2', name: 'Engine oil', intervalKm: 5000, lastServiceKm: 8000 },
    { id: 'demo-m-3', name: 'Tyres', intervalKm: 8000, lastServiceKm: 4200 },
  ],
};

// Tag every demo ride against the demo bike so Garage / VehicleCards roll up.
DEMO_RIDES.forEach((r) => { r.bikeId = DEMO_BIKE_ID; });

// Name a spread of rides the way a real rider would, so history reads lived-in.
([
  [4, 'Box Hill loop'],
  [8, 'Commute, the long way'],
  [10, 'Ace Cafe bike night'],
  [12, 'Rain, rain and more rain'],
  [19, 'Chain stretched, limped home'],
  [23, 'South Downs with Rico'],
  [24, 'Peaks day 3: home'],
  [25, 'Peaks day 2: Snake Pass'],
  [26, 'Peaks day 1: up north'],
  [27, 'Sunset run'],
  [31, 'First ride after service'],
  [37, 'Wales weekend day 1'],
  [36, 'Wales weekend day 2'],
  [42, 'Picked her up'],
] as const).forEach(([i, name]) => {
  if (DEMO_RIDES[i]) DEMO_RIDES[i].name = name;
});

// A few starred favourites, so Burn Trips has rides it keeps.
([
  [0, 'Early start, empty roads'],
  [6, 'Sunday twisties'],
  [15, 'Coast run with the crew'],
] as const).forEach(([i, name]) => {
  const ride = DEMO_RIDES[i];
  if (!ride) return;
  ride.starred = true;
  ride.name = name;
});

export const DEMO_COLLECTED_CARDS: CollectedCard[] = [
  {
    v: 1,
    i: 'demo-card-01',
    n: 'Rico\u2019s Panigale',
    m: 'Ducati Panigale V4',
    o: 'Rico',
    t: 'gold',
    tl: 'Gold',
    s: { totalRides: 84, totalDistanceMi: 2410, totalDurationSec: 612000, topSpeedMph: 168, maxLean: 52, maxGForce: 1.4 },
    ts: Date.now() - 9 * 86_400_000,
    key: 'demo-card-01::Rico::Rico\u2019s Panigale',
    collectedAt: Date.now() - 9 * 86_400_000,
  },
  {
    v: 1,
    i: 'demo-card-02',
    n: 'Marlowe\u2019s R1',
    m: 'Yamaha YZF-R1',
    o: 'Marlowe',
    t: 'silver',
    tl: 'Silver',
    s: { totalRides: 31, totalDistanceMi: 980, totalDurationSec: 248000, topSpeedMph: 154, maxLean: 47, maxGForce: 1.2 },
    ts: Date.now() - 21 * 86_400_000,
    key: 'demo-card-02::Marlowe::Marlowe\u2019s R1',
    collectedAt: Date.now() - 21 * 86_400_000,
  },
  {
    v: 1,
    i: 'demo-card-03',
    n: 'Jules\u2019 Speed Triple',
    m: 'Triumph Speed Triple 1200 RS',
    o: 'Jules',
    t: 'diamond',
    tl: 'Diamond',
    s: { totalRides: 212, totalDistanceMi: 6840, totalDurationSec: 1620000, topSpeedMph: 178, maxLean: 55, maxGForce: 1.7 },
    ts: Date.now() - 3 * 86_400_000,
    key: 'demo-card-03::Jules::Jules\u2019 Speed Triple',
    collectedAt: Date.now() - 3 * 86_400_000,
  },
  {
    v: 1,
    i: 'demo-card-04',
    n: 'Nora\u2019s SV650',
    m: 'Suzuki SV650',
    o: 'Nora',
    t: 'bronze',
    tl: 'Bronze',
    s: { totalRides: 14, totalDistanceMi: 320, totalDurationSec: 96000, topSpeedMph: 121, maxLean: 38, maxGForce: 1.0 },
    ts: Date.now() - 40 * 86_400_000,
    key: 'demo-card-04::Nora::Nora\u2019s SV650',
    collectedAt: Date.now() - 40 * 86_400_000,
  },
];

/**
 * Spectre cards (dog tags): Rico's from beating his Brands Hatch Indy time,
 * Marlowe's from the GP layout.
 */
export const DEMO_SPECTRE_CARDS: SpectreCard[] = [
  {
    key: 'demo-track-11248425-rico',
    card: { ...DEMO_COLLECTED_CARDS[0], ts: Date.now() - 2 * 86_400_000 },
    setterName: 'Rico',
    track: 'Brands Hatch Indy',
    timeSec: 52.318,
    targetSec: 52.904,
    earnedAt: Date.now() - 2 * 86_400_000,
    power: 'boost',
  },
  {
    key: 'demo-track-7218462-marlowe',
    card: { ...DEMO_COLLECTED_CARDS[1], ts: Date.now() - 9 * 86_400_000 },
    setterName: 'Marlowe',
    track: 'Brands Hatch Grand Prix',
    timeSec: 98.441,
    targetSec: 99.002,
    earnedAt: Date.now() - 9 * 86_400_000,
    power: 'heal',
  },
];

/**
 * The demo V4 Ducati's logbook history: bought second-hand from Marco, whose
 * rides (and older, already-burned trips) came with it.
 */
const DEMO_BOUGHT_AT = DEMO_BIKE.createdAt;
const DEMO_PREVIOUS_KEEPER = 'Marco';
const demoInheritedRides = ([
  // [days before hand-over, name, miles, minutes, top mph, lean L, lean R, convoy]
  [12, 'Last ride with Marco', 64, 88, 131, 44, 47, false],
  [26, 'Alps pass day', 142, 236, 118, 51, 49, true],
  [33, '', 38, 55, 109, 39, 42, false],
  [47, 'Track day warm-up', 22, 34, 149, 55, 56, false],
  [61, '', 51, 70, 116, 41, 38, true],
  [80, 'Coast to coast', 188, 301, 124, 43, 45, true],
  [102, '', 29, 44, 98, 35, 37, false],
  [131, 'Running-in done', 73, 110, 94, 31, 33, false],
] as const).map(([daysBefore, name, mi, mins, top, ll, lr, convoy], i) => {
  const start = DEMO_BOUGHT_AT - daysBefore * 86_400_000;
  return {
    id: `demo-inherited-${i}`,
    startedAt: new Date(start).toISOString(),
    endedAt: new Date(start + mins * 60_000).toISOString(),
    name: name || undefined,
    isConvoyRide: convoy,
    distance: mi,
    duration: mins * 60,
    averageSpeed: Math.round((mi / (mins / 60)) * 10) / 10,
    maxSpeed: top,
    maxLeanLeft: ll,
    maxLeanRight: lr,
    maxGForce: Math.round((1 + (ll + lr) / 200) * 100) / 100,
    owner: DEMO_PREVIOUS_KEEPER,
  };
});

export const DEMO_LOGBOOK = {
  owners: [{ name: DEMO_PREVIOUS_KEEPER, from: DEMO_BOUGHT_AT - 540 * 86_400_000, to: DEMO_BOUGHT_AT }],
  rides: demoInheritedRides,
  // Marco's older trips, burned from his history before the sale.
  archived: {
    rides: 19,
    convoyRides: 6,
    distance: 1310,
    duration: 19 * 5400,
    maxSpeed: 152,
    maxGForce: 1.5,
    maxLeanLeft: 48,
    maxLeanRight: 50,
    longestRide: 214,
    badges: { speedDemon: 2, journeyman: 3, fallback: 1 },
  },
  passport: 'BT-D4C1-0417',
  notes: [
    { id: 'demo-note-1', author: DEMO_PREVIOUS_KEEPER, at: DEMO_BOUGHT_AT - 400 * 86_400_000, text: tr("Termignoni slip-on fitted, stock can in the loft. Ask if you want it.") },
    { id: 'demo-note-2', author: DEMO_PREVIOUS_KEEPER, at: DEMO_BOUGHT_AT - 90 * 86_400_000, text: tr("Front tyre scrubbed in at the track day. Rear has maybe 2,000 miles left.") },
    { id: 'demo-note-3', author: DEMO_PREVIOUS_KEEPER, at: DEMO_BOUGHT_AT - 2 * 86_400_000, text: tr("Look after her. Warm-up takes a good five minutes when it is cold.") },
    { id: 'demo-note-4', author: DEMO_NAME, at: DEMO_BOUGHT_AT + 30 * 86_400_000, text: tr("Swapped to Pirelli Rosso IVs. Grip is unreal.") },
    { id: 'demo-note-5', author: DEMO_NAME, at: Date.now() - 60 * 86_400_000, text: tr("Chain adjusted at 8,900 km. Keep an eye on the rear sprocket.") },
    { id: 'demo-note-6', author: DEMO_NAME, at: Date.now() - 6 * 86_400_000, text: tr("Wales trip: 612 miles in two days, zero issues. Best bike I have owned.") },
  ],
};

/** Badge wallet: every badge type earned over a year of riding, two card copies already traded. */
export const DEMO_WALLET = {
  counts: {
    'speed-demon': 15,
    journeyman: 9,
    'lean-fiend': 6,
    'g-lock': 4,
    'corner-carver': 7,
    'night-owl': 5,
    'hard-ass': 3,
    'always-out': 2,
    fallback: 5,
  },
  spent: 20,
  kickbacks: 6,
};

/** Saved spots and recent searches on the Blacktop map. */
export const DEMO_SAVED_POIS = [
  { id: 'demo-poi-1', name: 'Home', lat: 51.4613, lng: -0.1156, createdAt: new Date(Date.now() - 300 * 86_400_000).toISOString() },
  { id: 'demo-poi-2', name: 'Ace Cafe London', lat: 51.5413, lng: -0.2789, createdAt: new Date(Date.now() - 200 * 86_400_000).toISOString() },
  { id: 'demo-poi-3', name: 'Box Hill viewpoint', lat: 51.2525, lng: -0.3107, createdAt: new Date(Date.now() - 150 * 86_400_000).toISOString() },
  { id: 'demo-poi-4', name: "Rico's garage", lat: 51.4012, lng: -0.2551, createdAt: new Date(Date.now() - 40 * 86_400_000).toISOString() },
];

// ── Saved routes, a trip in legs, notifications (Blacktop Console) ──
const DAY_MS = 86_400_000;
const WALES_POINTS = [
  { lat: 51.4613, lng: -0.1156, name: 'Home' },
  { lat: 52.3674, lng: -2.7181, name: 'Ludlow' },
  { lat: 52.7869, lng: -3.6497, name: 'Bwlch y Groes' },
  { lat: 51.4613, lng: -0.1156, name: 'Home' },
];
/** Saved routes (map/lib/savedRoutes): one with stops (the Wales weekend, a trip two legs in), one straight run. */
export const DEMO_SAVED_ROUTES: SavedRoute[] = [
  {
    id: 'demo-route-wales',
    name: 'Wales weekend',
    from: WALES_POINTS[0],
    // Two nights on the way, and what everyone's spent (the planner's days and Who owes who).
    via: [
      { ...WALES_POINTS[1], night: { ref: 'BT-4417' } },
      { ...WALES_POINTS[2], night: {} },
    ],
    to: WALES_POINTS[3],
    dayTotals: [[262_000, 14_700], [118_000, 9_300], [362_000, 15_600]],
    breaks: true,
    breakEvery: 90,
    people: ['Alex', 'Rico', 'Sam'],
    costs: [
      { id: 'demo-cost-1', what: 'Bunkhouse', amount: 96, by: 0, for: [] },
      { id: 'demo-cost-2', what: 'Fuel', amount: 41.5, by: 1, for: [] },
    ],
    distanceMeters: 742_000,
    durationSeconds: 39_600,
    createdAt: new Date(Date.now() - 60 * DAY_MS).toISOString(),
  },
  {
    id: 'demo-route-sunday',
    name: 'Sunday twisties',
    from: { lat: 51.4613, lng: -0.1156, name: 'Home' },
    to: { lat: 51.2525, lng: -0.3107, name: 'Box Hill viewpoint' },
    distanceMeters: 41_500,
    durationSeconds: 3_600,
    createdAt: new Date(Date.now() - 90 * DAY_MS).toISOString(),
  },
];

/** A finished trip: the Peak District over three days and four legs. */
const PEAKS_POINTS = [
  { lat: 51.4613, lng: -0.1156, name: 'Home' },
  { lat: 53.1383, lng: -1.5537, name: 'Matlock Bath' },
  { lat: 53.4211, lng: -1.8458, name: 'Snake Pass' },
  { lat: 53.2587, lng: -1.9101, name: 'Buxton' },
  { lat: 51.4613, lng: -0.1156, name: 'Home' },
];
/** Rides 26, 25 and 24 (oldest first): the Peak District, finished. Ride 25 took in two legs. */
const PEAKS_LEGS: [number, number, number, number, number, number][] = [
  // ride, from leg, to leg, miles, seconds, top mph
  [26, 0, 1, 152.4, 13_260, 88],
  [25, 1, 3, 96.8, 10_480, 74],
  [24, 3, 4, 171.2, 13_020, 96],
];
PEAKS_LEGS.forEach(([i, from, to, miles, secs, top]) => {
  const r = DEMO_RIDES[i];
  if (!r) return;
  r.distance = miles;
  r.duration = secs;
  r.averageSpeed = Math.round((miles / (secs / 3600)) * 10) / 10;
  r.maxSpeed = top;
  r.endedAt = new Date(Date.parse(r.startedAt) + secs * 1000).toISOString();
  r.trip = { tripId: 'demo-trip-peaks', name: 'Peak District run', from, to, total: 4 };
  r.starred = true;
});

// Ride 37 is the older: day 1, Home to Ludlow; ride 36 day 2, Ludlow to Bwlch y Groes.
([
  [37, 164.6, 14_160, 92],
  [36, 88.3, 9_900, 78],
] as const).forEach(([i, miles, secs, top], leg) => {
  const r = DEMO_RIDES[i];
  if (!r) return;
  r.distance = miles;
  r.duration = secs;
  r.averageSpeed = Math.round((miles / (secs / 3600)) * 10) / 10;
  r.maxSpeed = top;
  r.endedAt = new Date(Date.parse(r.startedAt) + secs * 1000).toISOString();
  r.trip = { tripId: 'demo-trip-wales', name: 'Wales weekend', from: leg, to: leg + 1, total: 3 };
  r.starred = true;
});

/**
 * The demo's trips (ride/lib/trips): the Wales weekend (days 1 and 2 are its first two legs, the ride home
 * still to do) and the Peak District run, finished.
 */
export const DEMO_TRIPS: Trip[] = (() => {
  const peaks = PEAKS_LEGS.map(([i, from, to]) => DEMO_RIDES[i] && { rideId: DEMO_RIDES[i].id, from, to, at: DEMO_RIDES[i].endedAt ?? DEMO_RIDES[i].startedAt }).filter(Boolean) as { rideId: string; from: number; to: number; at: string }[];
  const peaksStart = DEMO_RIDES[26]?.startedAt ?? new Date().toISOString();
  const peaksEnd = DEMO_RIDES[24]?.endedAt ?? new Date().toISOString();
  const day1 = DEMO_RIDES[37];
  const day2 = DEMO_RIDES[36];
  const links = [day1, day2].filter(Boolean).map((r, i) => ({ rideId: r.id, from: i, to: i + 1, at: r.endedAt ?? r.startedAt }));
  return [
    {
      id: 'demo-trip-wales',
      name: 'Wales weekend',
      routeId: 'demo-route-wales',
      points: WALES_POINTS,
      legsDone: links.length,
      rides: links,
      createdAt: day1?.startedAt ?? new Date().toISOString(),
      updatedAt: day2?.endedAt ?? new Date().toISOString(),
    },
    {
      id: 'demo-trip-peaks',
      name: 'Peak District run',
      points: PEAKS_POINTS,
      legsDone: 4,
      rides: peaks,
      createdAt: peaksStart,
      updatedAt: peaksEnd,
      finishedAt: peaksEnd,
    },
  ];
})();
/** Notifications in Blacktop Console (lib/inbox). */
export function demoInbox(): InboxItem[] {
  const now = Date.now();
  return [
    { id: 'demo-n-1', kind: 'convoy', title: tr("{0} joined the convoy", ['Rico']), at: now - 6 * 60_000, read: false },
    { id: 'demo-n-2', kind: 'weather', title: tr("Heavy rain heading your way"), body: tr("Around 3 pm, with strong gusts."), at: now - 50 * 60_000, read: false },
    { id: 'demo-n-3', kind: 'service', title: tr("🔧 {0} due soon", ['Chain lube']), body: tr("{0}: chain lube is due soon.", ['V4 Ducati']), url: `/garage?tab=maint&bike=${DEMO_BIKE_ID}`, ref: `maint-${DEMO_BIKE_ID}-demo-m-1`, at: now - 3 * 3_600_000, read: true },
    { id: 'demo-n-4', kind: 'crew', title: tr("{0} · Week results", ['Night Owls']), body: tr("You came 2nd on distance this week."), url: '/crew/leaderboard', at: now - 26 * 3_600_000, read: true },
    { id: 'demo-n-5', kind: 'general', title: tr("Leg {0} of {1} done", [2, 3]), body: 'Bwlch y Groes', url: '/trip/demo-trip-wales', at: now - 2 * DAY_MS, read: true },
  ];
}

export const DEMO_RECENT_LOCATIONS = [
  { id: 'demo-recent-1', name: 'Loomies Cafe', address: 'West Meon, Hampshire', lat: 51.0386, lng: -1.0848 },
  { id: 'demo-recent-2', name: 'Bwlch y Groes', address: 'Gwynedd, Wales', lat: 52.7869, lng: -3.6497 },
  { id: 'demo-recent-3', name: 'Devil\u2019s Punch Bowl', address: 'Hindhead, Surrey', lat: 51.1195, lng: -0.7196 },
];

export const DEMO_SCORES: ArcadeScores = {
  'hit-heavy': 14,    // peak Gs
  'petrol-head': 83,  // seconds survived
  'gridlock': 6,  // wins
};

/** Demo bests for the arcade's extra modes. */
export const DEMO_MODE_BESTS = {
  'hit-heavy-flurry': 41,      // punches in 10 s
  'hit-heavy-precision': 436,  // points out of 500
  'petrol-head-misses': 27,    // near misses in one run
};

const ACTIVE_MIN = 12;
const ACTIVE_MAX = 47; // strictly < 50

function randomActive(prev: number): number {
  // Very slow random walk — at most ±1 per tick, clamped inside bounds.
  const delta = Math.random() < 0.5 ? -1 : 1;
  let next = prev + delta;
  if (next < ACTIVE_MIN) next = ACTIVE_MIN + 1;
  if (next > ACTIVE_MAX) next = ACTIVE_MAX - 1;
  return next;
}

/**
 * ISO 3166-1 numeric country codes used by world-atlas/countries-110m.
 * Demo-mode glow weights (higher = brighter). Slightly varied so the
 * map feels alive without strobing.
 */
export const DEMO_COUNTRY_LIGHTS: Record<number, number> = {
  840: 14, // United States
  826: 9,  // United Kingdom
  380: 7,  // Italy
  764: 5,  // Thailand
  156: 11, // China
};

interface DemoState {
  enabled: boolean;
  activeRiders: number;
}

let state: DemoState = {
  enabled: (() => {
    try { return localStorage.getItem(LS_KEY) === '1'; } catch { return false; }
  })(),
  activeRiders: 24,
};

const listeners = new Set<() => void>();
let tickHandle: ReturnType<typeof setInterval> | null = null;

function emit() {
  for (const l of listeners) l();
}

function startTicker() {
  if (tickHandle) return;
  tickHandle = setInterval(() => {
    // ~40% chance to actually move each tick — keeps the count drifting
    // very slowly (a step every ~30-50s on average).
    if (Math.random() > 0.4) return;
    state = { ...state, activeRiders: randomActive(state.activeRiders) };
    emit();
  }, 18000);
}

function stopTicker() {
  if (tickHandle) {
    clearInterval(tickHandle);
    tickHandle = null;
  }
}

if (state.enabled) startTicker();

export function setDemoMode(on: boolean) {
  if (state.enabled === on) return;
  state = { ...state, enabled: on };
  try { localStorage.setItem(LS_KEY, on ? '1' : '0'); } catch {}
  if (on) startTicker(); else stopTicker();
  emit();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

function getSnapshot() {
  return state;
}

export function useDemoMode() {
  const s = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return s;
}

/** Non-reactive read for callers that don't need to re-render on toggle. */
export function isDemoModeActive(): boolean {
  return state.enabled;
}

/** Called whenever demo mode is switched on or off (for module stores that cache data). */
export function onDemoModeChange(cb: (enabled: boolean) => void): () => void {
  let last = state.enabled;
  const l = () => {
    if (state.enabled === last) return;
    last = state.enabled;
    cb(last);
  };
  listeners.add(l);
  return () => { listeners.delete(l); };
}
