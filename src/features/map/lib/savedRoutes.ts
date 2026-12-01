/**
 * Routes the rider saved (Blacktop Console → Plan a route, pages/PlanRoute):
 * from one place to another through any stops, the way between them worked out when saved
 * and its map tiles downloaded as an offline pack (so the route draws with no
 * signal). They're listed in the map's search like saved places: picking one
 * loads it as the route (its start a stop, its end the destination, as an
 * imported GPX route does), and it's removed there the same way, its tiles
 * with it. Kept on the phone (`blacktop_saved_routes`, carried by backups;
 * the tiles aren't, being IndexedDB).
 */
import { useSyncExternalStore } from 'react';
import { deletePack } from './offlinePacks';
import { tr } from '@/lib/i18n';
import { addDays, getCalendarItems, replaceRouteDays } from '@/features/calendar/lib/calendarStore';
import { routeDays } from '@/features/planner/lib/routeDays';
import { DEMO_SAVED_ROUTES, isDemoModeActive, useDemoMode } from '@/lib/demoMode';

export interface SavedRouteEnd {
  lat: number;
  lng: number;
  name: string;
  address?: string;
  /** A twisty pick's bends on the way here from the point before (ridden as "Twisty leg" stops). */
  shape?: { lat: number; lng: number }[];
  /** A night spent here: the day's riding ends, and the next sets off from here. */
  night?: Night;
}

export interface Night {
  phone?: string;
  website?: string;
  /** A booking reference, or anything worth having at the door. */
  ref?: string;
}

/** What the planner keeps about a route of several days beside the way itself (all of it on this phone). */
export interface RoutePlan {
  /** Its first day, YYYY-MM-DD: each of its days is then on the Blacktop Calendar. */
  start?: string;
  /** Suggest breaks while riding its days (being tried out here before ordinary rides), after this many minutes. */
  breaks?: boolean;
  breakEvery?: number;
  people?: string[];
  currency?: string;
  costs?: Array<{ id: string; what: string; amount: number; by: number; for: number[] }>;
}

export interface SavedRoute extends RoutePlan {
  id: string;
  name: string;
  from: SavedRouteEnd;
  /** Stops on the way, in order. */
  via?: SavedRouteEnd[];
  to: SavedRouteEnd;
  distanceMeters: number;
  durationSeconds: number;
  /** Each day's distance (m) and time (s), when it has nights. */
  dayTotals?: Array<[number, number]>;
  /** The offline pack holding its tiles (deleted with it). */
  packId?: string;
  createdAt: string;
}

const KEY = 'blacktop_saved_routes';
const MAX = 50;

function read(): SavedRoute[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as SavedRoute[]) : [];
    return Array.isArray(list) ? list.filter((r) => r && r.from && r.to) : [];
  } catch {
    return [];
  }
}

let routes: SavedRoute[] = typeof window !== 'undefined' ? read() : [];
const listeners = new Set<() => void>();
function commit(next: SavedRoute[]) {
  routes = next.slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(routes));
  } catch {
    /* this session only */
  }
  listeners.forEach((l) => l());
}

/** The rider's routes (demo mode: the demo's). */
export const getSavedRoutes = () => (isDemoModeActive() ? DEMO_SAVED_ROUTES : routes);

export function saveRoute(r: Omit<SavedRoute, 'id' | 'createdAt'>): SavedRoute {
  const route: SavedRoute = { ...r, id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  commit([route, ...routes]);
  syncCalendar(route);
  return route;
}

/** A saved route changed in the planner (the way itself, or what's kept about it). */
export function updateSavedRoute(id: string, patch: Partial<Omit<SavedRoute, 'id' | 'createdAt'>>): SavedRoute | null {
  const was = routes.find((r) => r.id === id);
  if (!was) return null;
  const route = { ...was, ...patch };
  commit(routes.map((r) => (r.id === id ? route : r)));
  if (was.packId && 'packId' in patch && patch.packId !== was.packId) void deletePack(was.packId).catch(() => {});
  syncCalendar(route);
  return route;
}

/** A dated route's days as ride plans on the calendar, which is how the Console and the reminders know of them. */
function syncCalendar(r: SavedRoute) {
  const had = getCalendarItems();
  const days = routeDays(r);
  replaceRouteDays(
    r.id,
    r.start
      ? days.map((d, n) => {
          const id = `route:${r.id}:${n}`;
          const was = had.find((i) => i.id === id);
          return {
            id,
            kind: 'plan' as const,
            day: addDays(r.start!, n),
            // A time or reminder changed there stays.
            time: was?.time ?? '09:00',
            title: days.length > 1 ? tr("{0}: day {1}", [r.name, n + 1]) : r.name,
            notify: was?.notify ?? true,
            createdAt: was?.createdAt ?? Date.now(),
            routeId: r.id,
            routeDay: n,
          };
        })
      : [],
  );
}

export async function deleteSavedRoute(id: string) {
  const r = routes.find((x) => x.id === id);
  commit(routes.filter((x) => x.id !== id));
  replaceRouteDays(id, []);
  if (r?.packId) await deletePack(r.packId).catch(() => {});
}

export function useSavedRoutes(): SavedRoute[] {
  const demo = useDemoMode().enabled;
  const real = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => routes,
    () => routes,
  );
  return demo ? DEMO_SAVED_ROUTES : real;
}
