import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import '@/lib/maplibreWorker';
import { MAP_PIXEL_RATIO } from '@/lib/maplibreWorker';
import { ChevronRight, Receipt, Route, Search } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { PixelLoader } from '@/components/PixelLoader';
import { SlidingPill } from '@/components/SlidingPill';
import { Button } from '@/components/ui/button';
import { RoadCardsNear } from '@/features/roadcards/components/RoadCardsNear';
import { PageTips } from '@/features/guide';
import { useExperience } from '@/features/experience';
import { useSettings } from '@/features/settings';
import { knownSpot } from '@/features/console/lib/whereRider';
import { collapseCredit } from '@/features/map/lib/collapseCredit';
import { loadDarkMapStyle, OPENFREEMAP_DARK_STYLE_URL } from '@/features/map/lib/darkStyle';
import { gradeLetter, RATING_STOPS } from '@/features/map/lib/roadRatings';
import { roadName } from '@/features/map/lib/roadNames';
import { whenStyleReady } from '@/features/map/lib/whenStyleReady';
import type { Box } from '@/features/map/lib/bendyRoads';
import { boxRound, demoRoads, newRoads, yourRoads, type NewRoad, type YourRoads as Roads } from '@/features/ride/lib/yourRoads';
import { metres, type Best, type LngLat } from '@/features/ride/lib/yourRoadsMaths';
import { isDemoModeActive } from '@/lib/demoMode';
import { formatDate } from '@/lib/format';
import { isThermal } from '@/lib/thermal';
import { kmText, metresText } from '@/lib/units';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** Where demo mode looks when the map has never been anywhere: the Peak District. */
const DEMO_SPOT = { lat: 53.22, lng: -1.93 };
/** How far round the rider new roads are looked for, km. */
const REACH_KM = 20;
/** Past this width of view there's too much map to look through at once. */
const WIDEST = 0.9;

type Tab = 'best' | 'new';
const colour = ['interpolate', ['linear'], ['get', 'score'], ...RATING_STOPS.flat()] as never;
const lineOf = (line: LngLat[], properties: object = {}): GeoJSON.Feature => ({ type: 'Feature', properties, geometry: { type: 'LineString', coordinates: line } });
const middle = (line: LngLat[]) => line[line.length >> 1];
/** The line's own colour at a score, for its grade. */
const chip = (score: number) => {
  const i = Math.max(1, RATING_STOPS.findIndex(([s]) => score <= s));
  const [[a, from], [b, to]] = score > RATING_STOPS[RATING_STOPS.length - 1][0] ? RATING_STOPS.slice(-2) : RATING_STOPS.slice(i - 1, i + 1);
  const t = Math.max(0, Math.min(1, (score - a) / (b - a)));
  const rgb = (c: string) => [1, 3, 5].map((k) => parseInt(c.slice(k, k + 2), 16));
  return `rgb(${rgb(from).map((v, k) => Math.round(v + (rgb(to)[k] - v) * t)).join(' ')})`;
};
/** The basemap colours its main roads too; here they step back so the rider's own are the ones in colour. */
function quietRoads(map: maplibregl.Map) {
  for (const l of map.getStyle().layers)
    if (l.type === 'line' && 'source-layer' in l && l['source-layer'] === 'transportation' && !/casing|rail/.test(l.id)) map.setPaintProperty(l.id, 'line-color', '#3a3d42');
}

/** Your roads: every road ridden on one map, coloured by its bends, with the best of them and good ones near by still to ride. */
export default function YourRoads() {
  const navigate = useNavigate();
  const { terms } = useExperience();
  const { settings } = useSettings();
  const [roads, setRoads] = useState<Roads | null>(null);
  const [fresh, setFresh] = useState<NewRoad[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>('best');
  const [picked, setPicked] = useState<LngLat[] | null>(null);
  const [moved, setMoved] = useState(false);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [spot] = useState(() => knownSpot() ?? (isDemoModeActive() ? DEMO_SPOT : null));

  useEffect(() => {
    let live = true;
    void (isDemoModeActive() ? demoRoads(spot ?? DEMO_SPOT) : yourRoads()).then((r) => {
      if (!live) return;
      setRoads(r);
      if (!r.best.length) setTab('new');
    });
    return () => {
      live = false;
    };
  }, [spot]);

  const turn = useRef(0);
  const look = useCallback(
    async (box: Box) => {
      if (!roads) return;
      const mine = ++turn.current;
      setLooking(true);
      setMoved(false);
      const found = await newRoads(box, roads.map).catch(() => null);
      if (mine !== turn.current) return;
      setLooking(false);
      setFailed(!found);
      if (found) setFresh(found);
    },
    [roads],
  );
  // New roads: round the rider, else round where they ride most.
  useEffect(() => {
    if (!roads) return;
    const home = spot ?? (roads.best[0] ? { lng: middle(roads.best[0].line)[0], lat: middle(roads.best[0].line)[1] } : null);
    if (home) void look(boxRound(home, REACH_KM));
    return () => {
      turn.current++;
    };
  }, [roads, spot, look]);

  // ── The map ──
  useEffect(() => {
    if (!boxRef.current) return;
    let m: maplibregl.Map | null = null;
    let gone = false;
    void loadDarkMapStyle()
      .catch((): string => OPENFREEMAP_DARK_STYLE_URL)
      .then((style) => {
        if (gone || !boxRef.current) return;
        m = new maplibregl.Map({ container: boxRef.current, style, center: spot ? [spot.lng, spot.lat] : [-1.5, 52.5], zoom: spot ? 9 : 5, attributionControl: { compact: true }, pixelRatio: MAP_PIXEL_RATIO, dragRotate: false, pitchWithRotate: false });
        m.touchZoomRotate.disableRotation();
        collapseCredit(m);
        m.on('moveend', (e) => {
          if ((e as { originalEvent?: unknown }).originalEvent) setMoved(true);
        });
        setMap(m);
      });
    return () => {
      gone = true;
      m?.remove();
      setMap(null);
    };
  }, [spot]);

  useEffect(() => {
    if (!map || !roads) return;
    return whenStyleReady(map, () => {
      const put = (id: string, features: GeoJSON.Feature[]) => {
        const data: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features };
        const had = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
        if (had) had.setData(data);
        else map.addSource(id, { type: 'geojson', data });
      };
      put('yr-picked', picked ? [lineOf(picked)] : []);
      put('yr-ridden', roads.pieces.map((p) => lineOf(p.line, { score: p.score, times: Math.min(10, p.times) })));
      put('yr-new', (fresh ?? []).map((r) => lineOf(r.line, { score: r.score })));
      if (map.getLayer('yr-ridden')) return;
      quietRoads(map);
      // Over every road of the map's, under its names.
      const layers = map.getStyle().layers;
      const last = layers.reduce((at, l, i) => ('source-layer' in l && l['source-layer'] === 'transportation' && l.type === 'line' ? i : at), -1);
      const under = layers.slice(last + 1).find((l) => l.type === 'symbol')?.id;
      const round = { 'line-cap': 'round', 'line-join': 'round' } as const;
      map.addLayer({ id: 'yr-picked', type: 'line', source: 'yr-picked', layout: round, paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 7, 14, 16], 'line-opacity': 0.9 } }, under);
      map.addLayer(
        {
          id: 'yr-ridden', type: 'line', source: 'yr-ridden', layout: round,
          // A road ridden often is a thicker one.
          paint: { 'line-color': colour, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, ['+', 1.5, ['*', 0.12, ['get', 'times']]], 14, ['+', 4.5, ['*', 0.45, ['get', 'times']]]] },
        },
        under,
      );
      map.addLayer({ id: 'yr-new', type: 'line', source: 'yr-new', paint: { 'line-color': colour, 'line-width': ['interpolate', ['linear'], ['zoom'], 7, 2.5, 14, 6], 'line-dasharray': [1.6, 1.1] } }, under);
    });
  }, [map, roads, fresh, picked]);

  const show = useCallback(
    (lines: LngLat[][], maxZoom: number) => {
      const b = new maplibregl.LngLatBounds();
      lines.forEach((l) => l.forEach((p) => b.extend(p)));
      if (map && !b.isEmpty()) map.fitBounds(b, { padding: 44, maxZoom, duration: isThermal() ? 0 : 900 });
    },
    [map],
  );
  // Opens on where the riding is.
  const opened = useRef(false);
  useEffect(() => {
    if (!map || !roads?.pieces.length || opened.current) return;
    opened.current = true;
    const near = spot ? roads.pieces.filter((p) => metres(p.line[0], [spot.lng, spot.lat]) < 60_000) : [];
    show((near.length ? near : roads.pieces).map((p) => p.line), 12);
  }, [map, roads, spot, show]);

  const pick = (line: LngLat[]) => {
    const off = picked === line;
    setPicked(off ? null : line);
    if (!off) show([line], 14);
  };
  const lookHere = () => {
    if (!map) return;
    const b = map.getBounds();
    const box = { west: b.getWest(), east: b.getEast(), south: b.getSouth(), north: b.getNorth() };
    const c = map.getCenter();
    setPicked(null);
    setTab('new');
    void look(box.north - box.south > WIDEST || box.east - box.west > WIDEST * 1.6 ? boxRound({ lat: c.lat, lng: c.lng }, REACH_KM) : box);
  };
  /** Its two ends as the plan's stops, by its own bends. */
  const plan = (line: LngLat[], name: string) => {
    const end = (p: LngLat) => ({ lat: p[1], lng: p[0] });
    const inside = [0.25, 0.5, 0.75].map((f) => end(line[Math.round((line.length - 1) * f)]));
    const swap = spot && metres([spot.lng, spot.lat], line[line.length - 1]) < metres([spot.lng, spot.lat], line[0]);
    const [a, z] = swap ? [line[line.length - 1], line[0]] : [line[0], line[line.length - 1]];
    navigate('/routes/new', { state: { road: { name, legs: [{ ...end(a), name }, { ...end(z), name: tr("End of {0}", [name]), shape: swap ? inside.reverse() : inside }] } } });
  };

  const rows: Array<Best | NewRoad> = tab === 'best' ? roads?.best ?? [] : fresh ?? [];
  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      <PageHeader
        title={tr("Your roads")}
        subtitle={roads ? (roads.metres ? tr("{0} of different road", [kmText(roads.metres / 1000)]) : tr("Every road you ride is drawn here")) : tr("Drawing your roads…")}
        backTo="/history"
      />
      <div className="flex-1 min-h-0 flex flex-col gap-3 short:flex-row">
        <div className="relative flex-1 min-h-0 min-w-0 rounded-2xl overflow-hidden border border-border" data-no-pull data-tip="roads-map">
          <div ref={boxRef} className="w-full h-full" role="img" aria-label={tr("Map of your roads")} />
          {!roads && (
            <div className="absolute inset-0 flex items-center justify-center">
              <PixelLoader className="w-8 h-8 text-accent" />
            </div>
          )}
          <div className="absolute left-3 top-3 rounded-xl border border-border bg-background/85 px-2.5 py-1.5 text-[11px] text-muted-foreground" aria-hidden>
            <span className="flex items-center gap-1.5">
              {tr("Straight")}
              <span className="h-1.5 w-16 rounded-full" style={{ background: `linear-gradient(90deg, ${RATING_STOPS.map(([, c]) => c).join(', ')})` }} />
              {tr("Bendy")}
            </span>
          </div>
          {moved && roads && (
            <Button size="sm" className="absolute top-3 right-3 h-12 rounded-xl" onClick={lookHere} disabled={looking}>
              <Search className="w-4 h-4 mr-1.5" />
              {tr("Look here")}
            </Button>
          )}
        </div>

        <div className="h-[44%] short:h-auto short:w-[46%] min-h-0 flex flex-col">
          <div role="tablist" className="relative grid grid-cols-2 gap-1 rounded-xl border border-accent/40 bg-background/60 p-0.5 mb-2.5 shrink-0" data-tip="roads-new">
            <SlidingPill />
            {([['best', tr("Your best")], ['new', tr("New near you")]] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => {
                  setTab(id);
                  setPicked(null);
                  if (id === 'new' && fresh?.length) show(fresh.map((r) => r.line), 12);
                }}
                className={cn('tall-hit relative z-[1] rounded-lg py-2 text-xs font-semibold transition-colors duration-300', tab === id ? 'text-accent-foreground' : 'text-accent/80')}
              >
                {label}
              </button>
            ))}
          </div>
          <ul className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-1">
            {tab === 'new' && settings.collectiblesEnabled && <RoadCardsNear at={spot} />}
            {tab === 'new' && looking && !rows.length && (
              <li className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <PixelLoader className="w-4 h-4" />
                {tr("Looking for bendy roads…")}
              </li>
            )}
            {rows.map((r) => (
              <RoadRow
                key={`${tab}${middle(r.line).join()}`}
                road={r}
                open={picked === r.line}
                away={tab === 'new' && spot ? metres(middle(r.line), [spot.lng, spot.lat]) : null}
                onPick={() => pick(r.line)}
                onPlan={(name) => plan(r.line, name)}
                onRide={'ride' in r ? () => navigate(`/ride/${r.ride}`) : undefined}
                rideWord={terms.car ? tr("Open the drive") : tr("Open the ride")}
              />
            ))}
            {roads && !rows.length && !(tab === 'new' && looking) && (
              <li className="py-6 px-4 text-center text-sm text-muted-foreground">
                {tab === 'best'
                  ? roads.metres
                    ? tr("No bendy roads yet. New near you has some to try.")
                    : tr("Your best roads show here once you've ridden some.")
                  : failed
                    ? tr("Couldn't look for new roads. Check your connection.")
                    : fresh
                      ? tr("Nothing bendy here you haven't ridden. Move the map and tap Look here.")
                      : tr("Move the map to somewhere you ride, then tap Look here.")}
              </li>
            )}
            {tab === 'best' && settings.burnTripsInterval !== 'off' && rows.length > 0 && <li className="px-1 pb-1 text-xs text-muted-foreground">{tr("Burn trips takes a cleared ride's roads off this map. Star the ones to keep.")}</li>}
          </ul>
        </div>
      </div>
      <PageTips
        page="your-roads"
        when={!!roads}
        tips={[
          { target: '[data-tip="roads-map"]', text: tr("Every road you've ridden, coloured by how bendy it is. The thicker the line, the more often you've been.") },
          { target: '[data-tip="roads-new"]', text: tr("New near you finds bendy roads you haven't ridden yet. They're the dashed ones.") },
        ]}
      />
    </div>
  );
}

function RoadRow({ road, open, away, onPick, onPlan, onRide, rideWord }: { road: Best | NewRoad; open: boolean; away: number | null; onPick: () => void; onPlan: (name: string) => void; onRide?: () => void; rideWord: string }) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void roadName(middle(road.line)).then((n) => live && setName(n));
    return () => {
      live = false;
    };
  }, [road]);
  const shown = name ?? tr("Unnamed road");
  const facts = [metresText(road.metres), away != null && tr("{0} away", [metresText(away)]), 'times' in road && (road.times === 1 ? tr("Ridden once") : tr("Ridden {0} times", [road.times])), 'at' in road && formatDate(new Date(road.at).toISOString())];
  return (
    <li className={cn('rounded-2xl border bg-card', open ? 'border-accent/60' : 'border-white/[0.06]')}>
      <button type="button" aria-expanded={open} onClick={onPick} className="w-full min-h-14 flex items-center gap-3 px-3 py-2.5 text-left">
        <span className="w-9 h-9 shrink-0 rounded-xl flex items-center justify-center text-base font-bold text-black" style={{ background: chip(road.score) }}>
          {gradeLetter(road.score)}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold leading-snug line-clamp-2">{shown}</span>
          <span className="block text-xs text-muted-foreground">{facts.filter(Boolean).join(' · ')}</span>
        </span>
        <ChevronRight className={cn('w-4 h-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <div className="flex gap-2 px-3 pb-3">
          <Button className="flex-1 h-12 rounded-2xl" onClick={() => onPlan(shown)}>
            <Route className="w-4 h-4 mr-2" />
            {tr("Plan a route")}
          </Button>
          {onRide && (
            <Button variant="outline" className="flex-1 h-12 rounded-2xl" onClick={onRide}>
              <Receipt className="w-4 h-4 mr-2" />
              {rideWord}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
