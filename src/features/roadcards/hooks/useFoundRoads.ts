import { useEffect, useMemo, useState } from 'react';
import type { RoadCard, RoadHeld } from '../lib/roadCards';

/** How far off a road still counts as near by, km. */
const REACH_KM = 250;
/** Its words, plain: no case, accents or marks; "d'Huez" as both "d huez" and "dhuez". */
const plain = (s: string) => {
  const t = s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  return `${t.replace(/[^\p{L}\p{N}]+/gu, ' ')} ${t.replace(/['’-]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ')}`;
};
const typed = (s: string) => s.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/['’-]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
type Library = typeof import('../lib/roadCards') & typeof import('../lib/roadNames');
let library: Library | null = null;

export interface FoundRoad {
  road: RoadCard;
  held?: RoadHeld;
  /** From where the rider is, km. */
  km: number | null;
}

/**
 * Road cards for a place search (the map's and the lobbies'): the ones near by (the Cards button), or the ones the
 * words name, by name, number or country. The list is only fetched once one of them is asked for, so the lobbies'
 * first load doesn't carry it.
 */
export function useFoundRoads({ on, near, query, at }: { on: boolean; near: boolean; query: string; at: { lat: number; lng: number } | null | undefined }): FoundRoad[] {
  const words = typed(query);
  const asked = on && (near || words.length >= (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(words) ? 2 : 3));
  const [lib, setLib] = useState(library);
  useEffect(() => {
    if (!asked || lib) return;
    let live = true;
    Promise.all([import('../lib/roadCards'), import('../lib/roadNames')]).then(
      ([a, b]) => {
        library = { ...a, ...b };
        if (live) setLib(library);
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [asked, lib]);
  const [lat, lng] = [at?.lat, at?.lng];
  return useMemo(() => {
    if (!lib || !asked) return [];
    const held = lib.roadsHeld();
    const all = lib.ROADS.map((road): FoundRoad => ({ road, held: held[road.id], km: lat != null && lng != null ? lib.kmAway(road, { lat, lng }) : null }));
    const byKm = (a: FoundRoad, b: FoundRoad) => (a.km ?? 0) - (b.km ?? 0);
    if (near) {
      if (lat == null) return [];
      // Nowhere near one: the nearest few, however far.
      return all.sort(byKm).filter((r, i) => i < 3 || r.km! < REACH_KM).slice(0, 12);
    }
    const every = words.split(' ').filter(Boolean);
    const has = (text: string) => every.every((w) => ` ${plain(text)}`.includes(` ${w}`));
    const named = all.filter((r) => has(r.road.name)).sort(byKm);
    const other = all.filter((r) => !named.includes(r) && has(`${r.road.name} ${lib.ALSO[r.road.id] ?? ''} ${lib.countryName(r.road.country)}`)).sort(byKm);
    return [...named, ...other].slice(0, 5);
  }, [lib, asked, near, words, lat, lng]);
}
