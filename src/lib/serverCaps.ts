import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isDemoModeActive, useDemoMode } from '@/lib/demoMode';

/**
 * Server features the app ships ahead of: their UI stays hidden until the
 * server has them (migrations go out separately, through Lovable). Each one is
 * probed once per launch, once there's a session, with a harmless read RPC:
 * "function not found" (PGRST202) means not yet; any answer from the function
 * itself, even a permission error, means it's there. Offline keeps the last answer (stored),
 * and a feature never seen is off. Demo mode shows everything (demo data).
 */
export type ServerCap = 'trackRecords' | 'switchback' | 'switchbackRepair' | 'switchbackRedline' | 'switchbackTiers' | 'switchbackCombos' | 'worldCountries' | 'calendar' | 'fuelPrices' | 'roadRatings' | 'salePacks' | 'followRide';

const PROBES: Record<ServerCap, () => PromiseLike<{ error: { code?: string } | null }>> = {
  switchback: () => supabase.rpc('cw_available' as never),
  // A part repair, to 60% (migration 20261020000000_card_wars_repair_to.sql).
  switchbackRepair: () => supabase.rpc('cw_repair_rules' as never),
  // Redline cards and the Wildcard dog tag (migration 20261021000000_card_wars_redline.sql).
  switchbackRedline: () => supabase.rpc('cw_redline_rules' as never),
  // A spin's card drawn by tier, the lowest on a shelf likeliest (migration 20261023000000_card_wars_spin_tiers.sql).
  switchbackTiers: () => supabase.rpc('cw_tier_rules' as never),
  // Combo Wildcards and the Wildcard's new round (migration 20261026000000_card_wars_wild_combos.sql).
  switchbackCombos: () => supabase.rpc('cw_wild_rules' as never),
  // Blacktop World's globe glowing by accounts per country, and its list (lib/profileCountry.ts).
  worldCountries: () => supabase.rpc('profile_country_counts' as never),
  // Calendar reminders and crew plans (migration 20261028000000_calendar_crew_events.sql).
  fuelPrices: () => supabase.rpc('fuel_prices_for' as never, { _ids: [] } as never),
  calendar: () => supabase.rpc('list_crew_events' as never, { _crew_codes: [], _from: new Date().toISOString(), _to: new Date().toISOString() } as never),
  // Road ratings from corner reports (migration 20261201000000_road_ratings.sql).
  roadRatings: () => supabase.rpc('road_ratings_in_bbox' as never, { _west: 0, _south: 0, _east: 0, _north: 0 } as never),
  // Sale packs (migration 20261205000000_sale_packs.sql).
  salePacks: () => supabase.rpc('my_sale_packs' as never),
  // Follow my ride's links (migration 20261207000000_follow_links.sql).
  followRide: () => supabase.rpc('my_follow' as never),
  trackRecords: () =>
    supabase.rpc('track_leaderboard' as never, { _osm_id: -1, _direction: 'cw', _vehicle_class: 'motorcycle', _limit: 1 } as never),
};

const KEY = 'bt.server_caps';

function load(): Partial<Record<ServerCap, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}

let caps = load();
const listeners = new Set<() => void>();
let probed = false;

function set(cap: ServerCap, on: boolean) {
  if (caps[cap] === on) return;
  caps = { ...caps, [cap]: on };
  try {
    localStorage.setItem(KEY, JSON.stringify(caps));
  } catch {
    /* kept for this launch only */
  }
  listeners.forEach((l) => l());
}

function ask() {
  // A feature the server has once, it keeps (migrations are never taken back), so only what hasn't
  // been seen yet is asked about: asking for all of them on every launch, on every phone, was seven
  // requests each time for answers that never change.
  for (const cap of Object.keys(PROBES) as ServerCap[]) {
    if (caps[cap]) continue;
    Promise.resolve(PROBES[cap]())
      .then(({ error }) => {
        if (!error) set(cap, true);
        else if (error.code === 'PGRST202' || error.code === '42883') set(cap, false);
        // A sign-in problem (PGRST3xx) says nothing about the feature; no code at all means the
        // request never reached the database (offline). Either way, keep what we knew.
        else if (error.code && !error.code.startsWith('PGRST3')) set(cap, true);
      })
      .catch(() => {});
  }
}

/**
 * Asks the server once per launch (App.tsx), and only as a signed-in rider:
 * before onboarding there's no session, every call would just be refused, so
 * it waits for the first sign-in instead.
 */
export function probeServerCaps() {
  if (probed) return;
  probed = true;
  void supabase.auth
    .getSession()
    .then(({ data }) => {
      if (data.session) return ask();
      const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
        if (!session) return;
        sub.subscription.unsubscribe();
        ask();
      });
    })
    .catch(() => {});
}

export function hasServerCap(cap: ServerCap): boolean {
  return isDemoModeActive() || !!caps[cap];
}

export function useServerCap(cap: ServerCap): boolean {
  const demo = useDemoMode().enabled;
  const on = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => !!caps[cap],
    () => !!caps[cap],
  );
  return demo || on;
}
