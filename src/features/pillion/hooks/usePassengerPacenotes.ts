import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useConvoyState } from '@/features/convoy';
import { fetchRouteThroughStops, type RouteResult } from '@/features/map/lib/routing';
import { findSharedRoute, onSharedRoute, waitForSharedRoute } from '@/features/map/lib/sharedRoute';
import { buildNavRoute, snapToRoute } from '@/features/map/lib/navigation';
import { buildPacenotes, type Pacenote } from '@/features/map/lib/pacenotes';
import { withMarks } from '@/features/map/lib/cornerNotes';
import { useRiderMarks } from '../lib/passengerRide';
import { noteLocationGranted } from '@/lib/locationGrant';

/** This far off the line for three fixes, the passenger's notes are for a road they aren't on. */
const OFF_M = 60;
/** Asking again for a route at most this often. */
const ASK_GAP_MS = 30_000;

export type NotesStatus = 'no-route' | 'waiting' | 'ready';

export interface PassengerNotes {
  status: NotesStatus;
  notes: Pacenote[];
  /** Metres along the route the bike is. */
  along: number;
  /** The first note not yet ridden past. */
  current: number;
  /** The bike's speed, m/s. */
  speed: number;
  /** The route's line, [lng, lat], for the map. */
  line: [number, number][] | null;
}

/**
 * Pace notes for the passenger: the convoy's route (the stops still to go: waypoints, then the
 * destination), taken from the rider's phone when it shares one (map/lib/sharedRoute, whatever its
 * vehicle) and asked of the server otherwise, then the same notes the rally voice calls
 * (map/lib/pacenotes), with where the bike is on them from this phone's own GPS. A new route from
 * the convoy (a reroute, a new waypoint) replaces the old one; off the line for a while, it asks again.
 */
export function usePassengerPacenotes(): PassengerNotes {
  const { convoy } = useConvoyState();
  const [fix, setFix] = useState<{ lat: number; lng: number; speed: number } | null>(null);
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [asking, setAsking] = useState(false);
  const hintRef = useRef<number | null>(null);
  const offRef = useRef(0);
  const askedAtRef = useRef(0);
  const [askSeq, setAskSeq] = useState(0);

  // The stops still to go, as every phone in the convoy has them.
  const ahead = useMemo(() => {
    const wps = convoy.waypoints.filter((w) => !w.isCompleted).sort((a, b) => a.orderIndex - b.orderIndex).map((w) => ({ lat: w.lat, lng: w.lng }));
    const d = convoy.destination;
    return d && Number.isFinite(d.lat) && Number.isFinite(d.lng) ? [...wps, { lat: d.lat, lng: d.lng }] : wps;
  }, [convoy.waypoints, convoy.destination]);
  const planKey = ahead.map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join(';');
  const fixRef = useRef(fix);
  fixRef.current = fix;
  const aheadRef = useRef(ahead);
  aheadRef.current = ahead;

  // The phone's own GPS, while the notes are on screen.
  useEffect(() => {
    if (!navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        noteLocationGranted();
        setFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, speed: Math.max(0, pos.coords.speed ?? 0) });
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // A route for the plan: the convoy's shared one first, then the server's.
  const haveFix = !!fix;
  useEffect(() => {
    if (!planKey) {
      setRoute(null);
      return;
    }
    const here = fixRef.current;
    if (!here) return;
    let cancelled = false;
    const stops = [{ lat: here.lat, lng: here.lng }, ...aheadRef.current];
    askedAtRef.current = Date.now();
    setAsking(true);
    void (async () => {
      const shared = findSharedRoute(stops, '*') ?? (await waitForSharedRoute(stops, '*'));
      const got = shared ?? (await fetchRouteThroughStops(stops, { steps: true, quiet: true }).catch(() => null));
      if (cancelled) return;
      setAsking(false);
      if (got) {
        hintRef.current = null;
        offRef.current = 0;
        setRoute(got);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [planKey, haveFix, askSeq]);

  // The rider's phone shared a new route (a reroute, the leader's): take it.
  useEffect(
    () =>
      onSharedRoute(() => {
        const here = fixRef.current;
        if (!here || !aheadRef.current.length) return;
        const r = findSharedRoute([{ lat: here.lat, lng: here.lng }, ...aheadRef.current], '*');
        if (r) {
          hintRef.current = null;
          offRef.current = 0;
          setRoute(r);
        }
      }),
    [],
  );

  const nav = useMemo(() => (route ? buildNavRoute(route) : null), [route]);
  const marks = useRiderMarks();
  const plain = useMemo(() => buildPacenotes(nav), [nav]);
  const notes = useMemo(() => withMarks(plain, marks), [plain, marks]);

  // Where the bike is on them; off the line for three fixes in a row, ask again.
  // (Before the screen is drawn: a new route counted from the old one's distance flashed the wrong card.)
  const [along, setAlong] = useState(0);
  useLayoutEffect(() => {
    if (!nav || !fix) return;
    const snap = snapToRoute(nav, fix, hintRef.current);
    if (snap.offset < OFF_M) {
      hintRef.current = snap.along;
      offRef.current = 0;
      setAlong(snap.along);
    } else if (++offRef.current >= 3 && Date.now() - askedAtRef.current > ASK_GAP_MS) {
      offRef.current = 0;
      setAskSeq((n) => n + 1);
    }
  }, [nav, fix]);

  let current = 0;
  while (current < notes.length && notes[current].end < along) current++;

  return {
    status: !planKey ? 'no-route' : !nav || asking && !notes.length ? 'waiting' : 'ready',
    notes,
    along,
    current,
    speed: fix?.speed ?? 0,
    line: (route?.geometry.coordinates as [number, number][] | undefined) ?? null,
  };
}
