/**
 * Closed roads: the road authority's own list where there's an open one (place-search closures.ts: one
 * file a country, read from the CDN, so the server only ever learns a country) and, everywhere, what
 * riders have reported closed. Which of them are on a route is worked out here (closureMatch.ts).
 */
import { supabase } from '@/integrations/supabase/client';
import { hereCountry } from '@/lib/riderCountry';
import { getLanguage, tr } from '@/lib/i18n';
import type { Hazard } from '@/features/hazards';
import type { Closure } from './closureMatch';

/** Countries with an official list (the server's own SOURCES). */
const COUNTRIES = new Set(['gb', 'nl', 'fr', 'es', 'fi', 'nz', 'ca']);
export const closureCountry = (c: string | null = hereCountry()): string | null => (c && COUNTRIES.has(c.toLowerCase()) ? c.toLowerCase() : null);

const FRESH_MS = 10 * 60_000;
const BUCKET_URL = `${import.meta.env.VITE_SUPABASE_URL ?? ''}/storage/v1/object/public/speed-cells/closures`;

interface ClosureFile {
  v: 1;
  at: number;
  credit: string;
  closures: Closure[];
}
const files = new Map<string, { read: number; file: ClosureFile }>();
const asking = new Map<string, Promise<ClosureFile | null>>();
/** The function doesn't know closures yet (an older one): not asked again this launch. */
let unsupported = false;

const valid = (f: unknown): f is ClosureFile => (f as ClosureFile)?.v === 1 && Array.isArray((f as ClosureFile).closures) && typeof (f as ClosureFile).at === 'number';

async function load(country: string): Promise<ClosureFile | null> {
  const had = files.get(country);
  if (had && Date.now() - had.read < FRESH_MS) return had.file;
  let file: ClosureFile | null = null;
  try {
    const res = await fetch(`${BUCKET_URL}/${country}.json`);
    const f = res.ok ? await res.json() : null;
    if (valid(f)) file = f;
  } catch {
    /* asked below */
  }
  if ((!file || Date.now() - file.at > FRESH_MS + 5 * 60_000) && !unsupported) {
    const { data, error } = await supabase.functions.invoke('place-search', { body: { kind: 'closures', country } });
    if (!error && valid(data)) file = data;
    else if ((error as { context?: { status?: number } } | null)?.context?.status === 400) unsupported = true;
  }
  // A day old is no use to anyone.
  if (file && Date.now() - file.at > 86_400_000) file = null;
  if (file) files.set(country, { read: Date.now(), file });
  return file ?? had?.file ?? null;
}

/** The official list where the rider is (empty where there's none, or it can't be had). */
export async function officialClosures(): Promise<{ closures: Closure[]; credit: string | null }> {
  const country = closureCountry();
  if (!country) return { closures: [], credit: null };
  let p = asking.get(country);
  if (!p) {
    p = load(country).finally(() => asking.delete(country));
    asking.set(country, p);
  }
  const f = await p.catch(() => null);
  return { closures: f?.closures ?? [], credit: f?.credit ?? null };
}

/** Riders' "Road closed" reports as closures. One nobody has agreed with yet counts; one more riders deny than confirm doesn't. */
export function reportedClosures(hazards: Hazard[]): Closure[] {
  return hazards
    .filter((h) => h.kind === 'closed' && h.denials <= h.confirmations)
    .map((h) => ({ id: `hz:${h.id}`, lines: [[[h.lng, h.lat]]], road: '', from: h.createdAt - 60_000, to: h.expiresAt, reported: true }));
}

/** "until Tue 06:00", "from Wed 21:00", or nothing when no end is known. */
export function closureWhen(c: Closure, now = Date.now()): string {
  const at = (t: number) => new Date(t).toLocaleString(getLanguage(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  if (c.times) return c.to ? tr("Closed at certain times until {0}", [at(c.to)]) : tr("Closed at certain times");
  if (c.from > now) return c.to ? tr("Closed {0} to {1}", [at(c.from), at(c.to)]) : tr("Closed from {0}", [at(c.from)]);
  return c.to ? tr("Closed until {0}", [at(c.to)]) : tr("Closed until further notice");
}

/** Its name, for a title. */
export const closureName = (c: Closure): string => (c.road ? tr("{0} closed", [c.road]) : tr("Road closed"));
