import { useSyncExternalStore } from 'react';
import { isDemoModeActive } from '@/lib/demoMode';
import { getLastView } from '@/features/map/lib/lastView';

/**
 * The rider's country, for features that only work in some. Worked out on the
 * phone from the Blacktop map's last position (lib/countryAt) and kept there
 * (`blacktop_country`); nothing is sent. Until the map has had a fix, the
 * phone's own region stands in. Two answers:
 *
 * - `hereCountry()`: where they are now (a network that's blocked, how a road
 *   sign looks).
 * - `homeCountry()`: where they live (their vehicle's register, money, how
 *   fuel is sold). A tour doesn't move it: somewhere else has to be where
 *   they've been found for `MOVE_AFTER_DAYS` running.
 */
const KEY = 'blacktop_country';
const RECHECK_KM = 40;
const MOVE_AFTER_DAYS = 45;

interface Kept {
  here: string;
  home: string;
  /** First found away from home (ms), in `here`. */
  since?: number;
  lat: number;
  lng: number;
}

/** ISO 3166: the world map's numbers to the two letters. */
const CODES =
  '4AF8AL10AQ12DZ24AO31AZ32AR36AU40AT44BS50BD51AM56BE64BT68BO70BA72BW76BR84BZ90SB96BN100BG104MM108BI112BY116KH120CM124CA140CF144LK148TD152CL156CN158TW170CO178CG180CD188CR191HR192CU196CY203CZ204BJ208DK214DO218EC222SV226GQ231ET232ER233EE238FK242FJ246FI250FR260TF262DJ266GA268GE270GM275PS276DE288GH300GR304GL320GT324GN328GY332HT340HN348HU352IS356IN360ID364IR368IQ372IE376IL380IT384CI388JM392JP398KZ400JO404KE408KP410KR414KW417KG418LA422LB426LS428LV430LR434LY440LT442LU450MG454MW458MY466ML478MR484MX496MN498MD499ME504MA508MZ512OM516NA524NP528NL540NC548VU554NZ558NI562NE566NG578NO586PK591PA598PG600PY604PE608PH616PL620PT624GW626TL630PR634QA642RO643RU646RW682SA686SN688RS694SL703SK704VN705SI706SO710ZA716ZW724ES728SS729SD732EH740SR748SZ752SE756CH760SY762TJ764TH768TG780TT784AE788TN792TR795TM800UG804UA807MK818EG826GB834TZ840US854BF858UY860UZ862VE887YE894ZM';
/** ISO numeric (the world map's ids) to the two letters. */
export const letters = (n: number) => new RegExp(`(?:^|[A-Z])${n}([A-Z]{2})`).exec(CODES)?.[1] ?? null;

function read(): Kept | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v && /^[A-Z]{2}$/.test(v.here) && /^[A-Z]{2}$/.test(v.home) ? v : null;
  } catch {
    return null;
  }
}
let kept: Kept | null = typeof window === 'undefined' ? null : read();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** The phone's own region, or null when its language names none. */
export function regionOfPhone(): string | null {
  try {
    const list = navigator.languages?.length ? navigator.languages : [navigator.language];
    for (const l of list) {
      const region = new Intl.Locale(l).region;
      if (region) return region.toUpperCase();
    }
    return new Intl.Locale(navigator.language).maximize().region?.toUpperCase() ?? null;
  } catch {
    return null;
  }
}

export const hereCountry = (): string | null => kept?.here ?? regionOfPhone();
export const homeCountry = (): string | null => kept?.home ?? regionOfPhone();

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const useHereCountry = () => useSyncExternalStore(subscribe, hereCountry, hereCountry);
export const useHomeCountry = () => useSyncExternalStore(subscribe, homeCountry, homeCountry);

function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.hypot(x, y) * 6371;
}

/** What's kept once they've been found in `c`. */
function nextKept(before: Kept | null, c: string, at: { lat: number; lng: number }, now: number): Kept {
  const spot = { lat: +at.lat.toFixed(1), lng: +at.lng.toFixed(1) };
  if (!before) return { here: c, home: c, ...spot };
  if (c === before.home) return { here: c, home: c, ...spot };
  const since = before.here === c && before.since ? before.since : now;
  if (now - since >= MOVE_AFTER_DAYS * 864e5) return { here: c, home: c, ...spot };
  return { here: c, home: before.home, since, ...spot };
}

let running = false;
/** At launch when idle: cheap unless they've moved, or are away from home. */
export async function syncRiderCountry(): Promise<void> {
  const at = getLastView();
  if (!at || running || isDemoModeActive()) return;
  if (kept && !kept.since && km(kept, at) < RECHECK_KM) return;
  running = true;
  try {
    let c: string | null;
    if (kept && km(kept, at) < RECHECK_KM) c = kept.here;
    else {
      const { countryAt } = await import('@/lib/countryAt');
      const n = countryAt(at.lat, at.lng);
      c = n === null ? null : letters(n);
    }
    // At sea, or off the map's coarse coastline: what was known stands.
    if (!c) return;
    kept = nextKept(kept, c, at, Date.now());
    localStorage.setItem(KEY, JSON.stringify(kept));
    emit();
  } catch {
    /* next launch */
  } finally {
    running = false;
  }
}

// ── What works where ──────────────────────────────────────────────────────

/** Networks that block Discord outright (it can't be connected or posted to). */
const NO_DISCORD = new Set(['CN', 'RU', 'TR', 'IR', 'KP']);
/** Where the pilot voice's download (Hugging Face) is blocked. */
const NO_PILOT_VOICE = new Set(['CN', 'KP']);

export const discordWorksIn = (c: string | null) => !c || !NO_DISCORD.has(c);
export const pilotVoiceWorksIn = (c: string | null) => !c || !NO_PILOT_VOICE.has(c);
