/**
 * Everything Blacktop Console's search can find besides its actions: every
 * screen (each game, the Speed Shop, the Garage's tabs and books, Wrapped…),
 * every setting (opening Settings at its section and lighting the row), the
 * rider's vehicles and viewings, each vehicle's manual jobs, trips, crews,
 * notifications, rides by name, town or date, and circuits from the library.
 * Matching is by words in any order, accents folded ("speed limit" finds
 * "Use the speed limit", "limit speed" too).
 */
import { useEffect, useMemo, useState, type ComponentType } from 'react';
import {
  Map as MapIcon, BarChart3, Bell, BookOpen, Bike, CalendarDays, Car, ClipboardList, FileText, Flag, Gamepad2, Gauge, Globe2, HardDrive, Megaphone,
  Play, Receipt, Route, Settings as SettingsIcon, ShieldCheck, ShoppingBag, Sparkles, Swords, Timer, Trophy, Users, Wrench, Zap,
  type LucideProps,
  Ghost, MountainSnow,
} from 'lucide-react';
import { tr } from '@/lib/i18n';
import { useSettings } from '@/features/settings';
import { useExperience } from '@/features/experience';
import { CARE_QUESTIONS } from '@/features/experience/lib/questions';
import { useGarage } from '@/features/garage';
import { useViewings } from '@/features/viewing';
import { jobsFor, kindOf } from '@/features/manuals';
import { useTrips } from '@/features/ride/lib/trips';
import { useRideHistory, withBurnedRides } from '@/features/ride';
import { useCrew, setActiveCrew } from '@/features/crew/useCrew';
import { useInbox } from '@/lib/inbox';
import { ROADS, countryName, useRoadsHeld } from '@/features/roadcards';

/** Folded for matching: lower case, accents off, so "cafe" finds "Café". */
export const fold = (s: string) => s.toLocaleLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** Every word of the query somewhere in the parts, in any order. */
export function matcher(query: string) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return (...parts: (string | undefined | null)[]) => {
    const text = fold(parts.filter(Boolean).join(' '));
    return words.length > 0 && words.every((w) => text.includes(w));
  };
}

export interface SearchHit {
  key: string;
  label: string;
  caption?: string;
  Icon: ComponentType<LucideProps>;
  /** In-app path, or something to run. */
  to?: string;
  run?: () => void;
}

interface Screen {
  id: string;
  label: string;
  path: string;
  Icon: ComponentType<LucideProps>;
  words?: string;
  show?: boolean;
}

/** A setting: its Settings section, its own label, and words a rider might type for it. */
const SETTINGS: Array<[section: string, label: string, words?: string]> = [
  [tr("Your Blacktop"), tr("App sounds"), 'click beep noise'],
  [tr("Your Blacktop"), tr("Ask when I set off"), 'moving start prompt'],
  [tr("Your Blacktop"), tr("Ask fuel prices when I stop"), 'petrol price'],
  [tr("Your Blacktop"), tr("Pixel-art cards"), 'pixel'],
  [tr("Your Blacktop"), tr("First-time tips"), 'help hints'],
  [tr("Your Blacktop"), tr("Show tips again"), 'help hints'],
  [tr("Your Blacktop"), tr("Thermal / high-speed mode"), 'battery performance'],
  [tr("Your Blacktop"), tr("Go full screen"), 'fullscreen'],
  [tr("Safety"), tr("Speed alerts"), 'amber red'],
  [tr("Safety"), tr("Use the speed limit"), 'speed limit'],
  [tr("Safety"), tr("Amber warning"), 'speed'],
  [tr("Safety"), tr("Red alert"), 'speed'],
  [tr("Safety"), tr("Crash check"), 'crash detection auto rescue accident'],
  [tr("Safety"), tr("Impact sensitivity"), 'crash'],
  [tr("Safety"), tr("Stop window after impact"), 'crash'],
  [tr("Safety"), tr("Riders nearby"), 'rescue reach'],
  [tr("Safety"), tr("Emergency contact"), 'sos text family'],
  [tr("Safety"), tr("Follow my ride"), 'family live location share link'],
  [tr("Safety"), tr("Medical ID"), 'blood allergies medication'],
  [tr("Safety"), tr("Breakdown cover"), 'recovery'],
  [tr("Safety"), tr("Rescue drill"), 'test practice'],
  [tr("Safety"), tr("Binder"), 'documents insurance licence'],
  [tr("Safety"), tr("Unlock pattern"), 'alarm pattern lock'],
  [tr("Safety"), tr("Sensitivity"), 'alarm anti-theft'],
  [tr("Safety"), tr("Turn off with my intercom"), 'alarm bluetooth'],
  [tr("Ride metrics"), tr("Speed"), 'mph km/h units'],
  [tr("Ride metrics"), tr("Distance"), 'miles km units'],
  [tr("Ride metrics"), tr("Spoken ride updates"), 'voice'],
  [tr("Ride metrics"), tr("Enable G-force gauge"), 'g meter'],
  [tr("Ride metrics"), tr("Enable lean angle"), 'lean'],
  [tr("Ride metrics"), tr("Warning threshold"), 'lean'],
  [tr("Ride metrics"), tr("3D ride flyover"), 'video replay'],
  [tr("Ride metrics"), tr("Ride overlay"), 'video gopro'],
  [tr("Ride metrics"), tr("Voice channel recording"), 'audio'],
  [tr("Navigation"), tr("Spoken directions"), 'voice turn by turn'],
  [tr("Navigation"), tr("Voice style"), 'rally cockpit pacenotes'],
  [tr("Navigation"), tr("Pilot voice"), 'voice download'],
  [tr("Navigation"), tr("Traffic cameras"), 'speed cameras'],
  [tr("Navigation"), tr("Weather overlay"), 'rain radar'],
  [tr("Navigation"), tr("Weather routing"), 'rain detour'],
  [tr("Navigation"), tr("Wind warnings"), 'gusts'],
  [tr("Navigation"), tr("Wind on the map"), 'gusts layer'],
  [tr("Your Blacktop"), tr("Living garage"), 'wash dirt grime clean'],
  [tr("Navigation"), tr("Corner memory"), 'pacenotes smooth rough bends'],
  [tr("Navigation"), tr("Climbs"), 'hills gradient descent'],
  [tr("Navigation"), tr("Road closures"), 'roadworks closed'],
  [tr("Navigation"), tr("Road ratings"), 'twisty corners'],
  [tr("Navigation"), tr("Help rate roads"), 'ratings'],
  [tr("Navigation"), tr("Route preferences"), 'avoid motorways tolls ferries unpaved'],
  [tr("Navigation"), tr("Nearby riders"), 'proximity'],
  [tr("Navigation"), tr("Spoken hazard warnings"), 'hazards voice'],
  [tr("Navigation"), tr("Car display"), 'android auto carplay'],
  [tr("Navigation"), tr("Blacktop Radio"), 'music'],
  [tr("Navigation"), tr("Remember where I parked"), 'parking'],
  [tr("Navigation"), tr("Map look"), 'infrared night vision crt noir'],
  [tr("Navigation"), tr("Night map"), 'dark dim ember'],
  [tr("Accent colour"), tr("Accent colour"), 'colour color theme'],
  [tr("Privacy"), tr("Log peak speed & Gs"), 'public road privacy peaks hidden'],
  [tr("Privacy"), tr("Convoy replays"), 'flyover video everyone group'],
  [tr("Privacy"), tr("Storage"), 'space'],
  [tr("Privacy"), tr("Back up this phone"), 'backup restore export'],
  [tr("Privacy"), tr("Recovery code"), 'account restore'],
  [tr("Privacy"), tr("Burn Button"), 'delete account wipe'],
  [tr("Privacy"), tr("Device check"), 'permissions'],
  [tr("Privacy"), tr("What's new"), 'updates changelog'],
  [tr("Notifications"), tr("Notifications"), 'push alerts'],
  [tr("Discord"), tr("Discord"), 'webhook'],
  [tr("Blacktop World"), tr("Blacktop World"), 'globe crews'],
];

export function settingsLink(section: string, label: string): string {
  return `/settings?section=${encodeURIComponent(section)}&find=${encodeURIComponent(label)}`;
}

export function useSearchEverything(query: string): SearchHit[] {
  const { settings } = useSettings();
  const exp = useExperience();
  const { bikes, activeBike } = useGarage();
  const viewings = useViewings();
  const trips = useTrips();
  const { allRides } = useRideHistory();
  const crew = useCrew();
  const { items: inbox } = useInbox();
  const circuits = useCircuitHits(query);
  const roadsHeld = useRoadsHeld();

  return useMemo(() => {
    const hit = matcher(query);
    const out: SearchHit[] = [];
    const bike = activeBike ?? bikes[0] ?? null;
    const bikeQ = bike ? `&bike=${bike.id}` : '';

    const screens: Screen[] = [
      { id: 'speedshop', label: tr("Speedshop"), path: '/speedshop', Icon: ShoppingBag, words: 'shop store cards survey' },
      { id: 'arcade', label: tr("Arcade"), path: '/arcade', Icon: Gamepad2, words: 'games' },
      { id: 'switchback', label: tr("SwitchBack"), path: '/arcade/switchback', Icon: Swords, words: 'card battle game deck' },
      { id: 'hitheavy', label: tr("Hit Heavy"), path: '/arcade/hit-heavy', Icon: Zap, words: 'punch game' },
      { id: 'petrolhead', label: tr("Petrol Head"), path: '/arcade/petrol-head', Icon: Car, words: 'traffic game' },
      { id: 'ghostlap', label: tr("Ghost Lap"), path: '/arcade/ghost-lap', Icon: Ghost, words: 'racing race circuit lap game' },
      { id: 'gridlock', label: tr("Gridlock"), path: '/arcade/gridlock', Icon: Gamepad2, words: 'light trail game' },
      { id: 'world', label: tr("Blacktop World"), path: '/world', Icon: Globe2, words: 'globe vault cards' },
      { id: 'vault', label: tr("Full vault"), path: '/world?vault=1', Icon: Trophy, words: 'cards stickers collection' },
      { id: 'leaderboard', label: tr("Crew leaderboards"), path: '/crew/leaderboard', Icon: Trophy, words: 'crew board scores' },
      { id: 'challenges', label: tr("Crew challenges"), path: '/crew/challenges', Icon: Flag, words: 'weekly crew' },
      { id: 'crewconvoys', label: tr("Crew convoys"), path: '/crew/convoys', Icon: Users, words: 'spectate join' },
      { id: 'createconvoy', label: tr("Start convoy"), path: '/create-convoy', Icon: Users, words: 'group start' },
      { id: 'joinconvoy', label: tr("Join convoy"), path: '/join-convoy', Icon: Users, words: 'group code qr passenger' },
      { id: 'sololobby', label: tr("Solo lobby"), path: '/solo-lobby', Icon: Route, words: 'ride alone destination' },
      { id: 'planroute', label: tr("Plan a route"), path: '/routes/new', Icon: Route, words: 'tour planner trip stops' },
      { id: 'track', label: tr("Track Day"), path: '/track', Icon: Timer, words: 'lap timer circuit pit crew' },
      { id: 'garage', label: tr("Garage"), path: '/garage', Icon: Wrench, words: 'vehicles bike car' },
      { id: 'maint', label: tr("Maintenance"), path: `/garage?tab=maint${bikeQ}`, Icon: Wrench, words: 'service due garage' },
      { id: 'manuals', label: tr("Manuals"), path: `/garage?tab=maint${bikeQ}`, Icon: BookOpen, words: 'workshop manual how to jobs' },
      { id: 'inspections', label: tr("Inspections"), path: `/garage?tab=binder${bikeQ}`, Icon: ClipboardList, words: 'mot tax official checks register' },
      { id: 'binder', label: tr("Binder"), path: '/binder', Icon: FileText, words: 'documents insurance licence going abroad' },
      { id: 'logbook', label: tr("Logbook"), path: `/garage?logbook=stats${bikeQ}`, Icon: BookOpen, words: 'notes history', show: !!bike },
      { id: 'ledger', label: tr("Ledger"), path: `/garage?logbook=ledger${bikeQ}`, Icon: Receipt, words: 'costs parts money tyres', show: !!bike },
      { id: 'handover', label: tr("Hand-over"), path: `/garage?logbook=handover${bikeQ}`, Icon: Receipt, words: 'sell sale pack change of keeper', show: !!bike },
      { id: 'roads', label: tr("Your roads"), path: '/roads', Icon: MapIcon, words: 'bendy twisty ridden new near map best' },
      { id: 'history', label: tr("History"), path: '/history', Icon: Receipt, words: 'rides receipts' },
      { id: 'stats', label: tr("Stats"), path: '/stats', Icon: BarChart3, words: 'badges totals instruments' },
      { id: 'wrapped-week', label: tr("This week's Wrapped"), path: '/wrapped/week', Icon: Sparkles, words: 'wrapped summary' },
      { id: 'wrapped-month', label: tr("This month"), path: '/wrapped/month', Icon: Sparkles, words: 'wrapped summary' },
      { id: 'wrapped-year', label: tr("This year"), path: '/wrapped/year', Icon: Sparkles, words: 'wrapped summary' },
      { id: 'wrapped-all', label: tr("All time"), path: '/wrapped/all', Icon: Sparkles, words: 'wrapped summary' },
      { id: 'calendar', label: tr("Blacktop Calendar"), path: '/calendar', Icon: CalendarDays, words: 'stopwatch clock plans reminders' },
      { id: 'storage', label: tr("Storage"), path: '/storage', Icon: HardDrive, words: 'space videos offline maps' },
      { id: 'whatsnew', label: tr("What's new"), path: '/whats-new', Icon: Megaphone, words: 'updates' },
      { id: 'settings', label: tr("Settings"), path: '/settings', Icon: SettingsIcon, words: 'options preferences' },
      { id: 'setup', label: tr("Redo full setup"), path: '/setup', Icon: SettingsIcon, words: 'onboarding vehicles' },
      { id: 'demo', label: tr("Demo"), path: '/demo', Icon: Play, words: 'tour film' },
      { id: 'enterprise', label: tr("Blacktop Enterprise"), path: '/enterprise', Icon: Globe2, words: 'business school dealer' },
      { id: 'privacy', label: tr("Privacy Policy"), path: '/privacy', Icon: ShieldCheck },
      { id: 'terms', label: tr("Terms & Safety"), path: '/terms', Icon: FileText },
    ];
    for (const s of screens) if (s.show !== false && hit(s.label, s.words)) out.push({ key: `screen:${s.id}`, label: s.label, caption: tr("Open"), Icon: s.Icon, to: s.path });

    for (const [section, label, words] of SETTINGS) {
      if (hit(label, section, words)) out.push({ key: `set:${section}:${label}`, label, caption: [tr("Settings"), section].join(' · '), Icon: SettingsIcon, to: settingsLink(section, label) });
    }
    for (const q of CARE_QUESTIONS) {
      if (hit(q.label)) out.push({ key: `care:${q.id}`, label: q.label, caption: [tr("Settings"), tr("Your Blacktop")].join(' · '), Icon: SettingsIcon, to: settingsLink(tr("Your Blacktop"), q.label) });
    }

    {
      for (const b of bikes) {
        if (hit(b.name, b.makeModel)) out.push({ key: `bike:${b.id}`, label: b.name, caption: [tr("Garage"), b.makeModel].filter(Boolean).join(' · '), Icon: Bike, to: `/garage?bike=${b.id}` });
        const kind = kindOf(b, exp.vehicles);
        if (!kind) continue;
        for (const j of jobsFor(kind)) {
          if (hit(j.title)) out.push({ key: `job:${b.id}:${j.id}`, label: j.title, caption: [tr("Manuals"), b.name].join(' · '), Icon: BookOpen, to: `/garage?tab=maint&bike=${b.id}&manual=${j.id}` });
        }
      }
      for (const v of viewings) if (hit(v.name)) out.push({ key: `view:${v.id}`, label: v.name, caption: tr("Viewing notes"), Icon: ClipboardList, to: `/garage?viewing=${v.id}` });
    }

    for (const t of trips) if (hit(t.name)) out.push({ key: `trip:${t.id}`, label: t.name, caption: tr("Trip"), Icon: Route, to: `/trip/${t.id}` });

    {
      for (const c of crew.crews ?? []) {
        if (hit(c.name, c.code)) out.push({ key: `crew:${c.code}`, label: c.name, caption: tr("Crew"), Icon: Users, run: () => setActiveCrew(c.code), to: '/world' });
      }
    }

    for (const n of inbox) {
      if (hit(n.title, n.body)) out.push({ key: `inbox:${n.id}`, label: n.title, caption: [tr("Notifications"), n.body].filter(Boolean).join(' · '), Icon: Bell, to: n.url });
    }

    // Rides: by name, a town it passed through, or its date ("june", "2025").
    const kept = new Set(allRides.map((r) => r.id));
    let rides = 0;
    for (const r of withBurnedRides(allRides)) {
      if (rides >= 6) break;
      const d = new Date(r.startedAt);
      if (Number.isNaN(d.getTime())) continue;
      const date = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      if (!hit(r.name, date, ...(r.places ?? []).map((p) => p.name))) continue;
      rides += 1;
      out.push({
        key: `ride:${r.id}`,
        label: r.name || date,
        caption: [r.passenger ? tr("As a passenger") : tr("Rides"), date].join(' · '),
        Icon: Gauge,
        to: kept.has(r.id) ? `/ride/${r.id}` : '/history',
      });
    }

    if (settings.collectiblesEnabled) {
      let roads = 0;
      for (const r of ROADS) {
        if (roads >= 6 || query.trim().length < 3) break;
        if (!hit(r.name, countryName(r.country), tr("Road cards"))) continue;
        roads += 1;
        out.push({ key: `road:${r.id}`, label: r.name, caption: [tr("Road card"), roadsHeld[r.id]?.at ? tr("Earned") : countryName(r.country)].join(' · '), Icon: MountainSnow, to: `/world?road=${r.id}` });
      }
    }

    for (const c of circuits) out.push(c);
    return out;
  }, [query, settings, exp, bikes, activeBike, viewings, trips, allRides, crew, inbox, circuits, roadsHeld]);
}

/** Circuits from the static library (no server), loaded the first time a search could want them. */
function useCircuitHits(query: string): SearchHit[] {
  const { settings } = useSettings();
  const [hits, setHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    if (query.trim().length < 3) {
      setHits([]);
      return;
    }
    let live = true;
    void import('@/features/track/lib/circuitLibrary').then(async (m) => {
      const all = await m.loadCircuitIndex().catch(() => []);
      if (!live) return;
      setHits(
        m.searchCircuits(all, query, null, 4).map((c) => ({
          key: `circuit:${c.id}`,
          label: c.name,
          caption: tr("Track Day"),
          Icon: Timer,
          to: `/track?circuit=${c.id}`,
        })),
      );
    });
    return () => {
      live = false;
    };
  }, [query]);
  return hits;
}
