import { useEffect, useMemo, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { Ban } from 'lucide-react';
import { toast } from 'sonner';
import { tr } from '@/lib/i18n';
import { lucideImage } from '@/lib/iconImage';
import { useHereCountry } from '@/lib/riderCountry';
import { useHazards } from '@/features/hazards';
import { whenStyleReady } from '../lib/whenStyleReady';
import { closureCountry, closureName, closureWhen, officialClosures, reportedClosures } from '../lib/closures';
import { closuresOnRoute, shutAt, type Closure, type ClosureHit, type LngLat } from '../lib/closureMatch';

/**
 * Closed roads on a map (Settings → Navigation → Road closures; on by default): red lines and no-entry
 * tiles for the ones shut now or within the day, and the ones a route runs into. The country's list is
 * read while the map is on screen or guiding, every ten minutes at most.
 */
const SOURCE = 'bt-closures';
const LINE = 'bt-closures-line';
const ICON = 'bt-closures-icon';
const PR = 2;
const DAY = 86_400_000;

let tile: Promise<ImageData> | null = null;
function tileImage(): Promise<ImageData> {
  tile ??= (async () => {
    const size = 26 * PR;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.beginPath();
    g.roundRect(PR, PR, size - 2 * PR, size - 2 * PR, 7 * PR);
    g.fillStyle = '#dc2626';
    g.fill();
    g.lineWidth = 1.5 * PR;
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.stroke();
    try {
      const icon = await lucideImage(Ban, { color: '#ffffff', strokeWidth: 2.6 });
      g.drawImage(icon, 5 * PR, 5 * PR, 16 * PR, 16 * PR);
    } catch {
      tile = null; // plain for now; drawn again next time
    }
    return g.getImageData(0, 0, size, size);
  })();
  return tile;
}

function addLayers(map: MapLibreMap, image: ImageData) {
  if (!map.hasImage(ICON)) map.addImage(ICON, image, { pixelRatio: PR });
  if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  if (!map.getLayer(LINE)) {
    map.addLayer({
      id: LINE,
      type: 'line',
      source: SOURCE,
      minzoom: 8,
      filter: ['==', ['geometry-type'], 'LineString'],
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': '#dc2626', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2, 14, 6], 'line-dasharray': [1.2, 0.7], 'line-opacity': ['case', ['get', 'now'], 0.95, 0.5] },
    });
  }
  if (!map.getLayer(ICON)) {
    map.addLayer({
      id: ICON,
      type: 'symbol',
      source: SOURCE,
      minzoom: 8,
      filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'icon-image': ICON, 'icon-size': ['interpolate', ['linear'], ['zoom'], 8, 0.55, 14, 1], 'icon-allow-overlap': true },
      paint: { 'icon-opacity': ['case', ['get', 'now'], 1, 0.6] },
    });
  }
}

/** Drawn: shut now, or within a day. Riders' own reports have their hazard pin already. */
function features(list: Closure[]): GeoJSON.Feature[] {
  const now = Date.now();
  return list
    .filter((c) => !c.reported && c.from < now + DAY && (c.to == null || c.to > now))
    .flatMap((c) => {
      const properties = { id: c.id, now: shutAt(c, now) && !c.times };
      const longest = c.lines.reduce((a, b) => (b.length > a.length ? b : a), c.lines[0]);
      return [
        // Two far-apart ends say nothing of the way between them: a tile at each, no line across the fields.
        ...c.lines.filter((l) => l.length > 2 || (l.length === 2 && Math.hypot(l[0][0] - l[1][0], l[0][1] - l[1][1]) < 0.004)).map((l) => ({ type: 'Feature' as const, properties, geometry: { type: 'LineString' as const, coordinates: l } })),
        { type: 'Feature' as const, properties, geometry: { type: 'Point' as const, coordinates: longest[Math.floor((longest.length - 1) / 2)] } },
      ];
    });
}

export interface ClosureRoute {
  coordinates: LngLat[];
  seconds: number;
  startMs?: number;
}

export function useClosures(map: MapLibreMap | null, enabled: boolean, live: boolean, route: ClosureRoute | null) {
  const here = useHereCountry();
  const hazards = useHazards();
  const [official, setOfficial] = useState<Closure[]>([]);
  const [credit, setCredit] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !live || !closureCountry(here)) {
      if (!enabled || !closureCountry(here)) setOfficial([]);
      return;
    }
    let on = true;
    const read = () =>
      void officialClosures().then((r) => {
        if (!on) return;
        setOfficial(r.closures);
        setCredit(r.credit);
      });
    read();
    const timer = window.setInterval(read, 10 * 60_000);
    return () => {
      on = false;
      window.clearInterval(timer);
    };
  }, [enabled, live, here]);

  // Riders' reports change with every fetch of hazards: only when the closed ones do.
  const reportedKey = hazards.filter((h) => h.kind === 'closed').map((h) => `${h.id}:${h.confirmations}:${h.denials}`).join('|');
  const all = useMemo(
    () => (enabled ? [...official, ...reportedClosures(hazards)] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [enabled, official, reportedKey],
  );
  const allRef = useRef(all);
  allRef.current = all;

  useEffect(() => {
    if (!map) return;
    let gone = false;
    const set = () => (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: features(allRef.current) });
    const cancel = whenStyleReady(map, () => {
      if (map.getLayer(ICON)) return set();
      if (!allRef.current.length) return;
      void tileImage().then((image) => {
        if (gone || !map.getStyle()) return;
        addLayers(map, image);
        set();
      });
    });
    return () => {
      gone = true;
      cancel();
    };
  }, [map, all]);

  useEffect(() => {
    if (!map) return;
    const click = (e: { features?: { properties: Record<string, unknown> }[] }) => {
      const c = allRef.current.find((x) => x.id === e.features?.[0]?.properties?.id);
      if (c) toast(closureName(c), { description: closureWhen(c), duration: 8000 });
    };
    map.on('click', ICON, click as never);
    return () => {
      map.off('click', ICON, click as never);
    };
  }, [map]);

  const hits = useMemo<ClosureHit[]>(
    () => (route && all.length ? closuresOnRoute(all, { coordinates: route.coordinates, seconds: route.seconds, startMs: route.startMs ?? Date.now() }) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [route?.coordinates, route?.startMs, all],
  );
  return { hits, credit: all.some((c) => !c.reported) ? credit : null };
}
