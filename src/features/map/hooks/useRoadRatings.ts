import { useEffect } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { whenStyleReady } from '../lib/whenStyleReady';
import { isDemoModeActive } from '@/lib/demoMode';
import { cellCentre, demoCells, gradeLetter, RATING_STOPS, rateLines, ratedAreas, ratedCells, type RatedCell } from '../lib/roadRatings';

/**
 * The road ratings layer (Settings → Navigation → Road ratings, and Console's
 * quick action): zoomed out, areas with their grade; closer, the rated corners;
 * from zoom 12 the roads themselves, coloured where riders' corner reports have
 * rated them, traced over the basemap's own roads (already loaded: no requests
 * of their own). Under the route and the labels, lighter while guiding. Looked
 * at once the map has stopped, at most every 1.5 s (5 s while guiding, when the
 * camera never stops), only with the map on screen.
 */
const ROADS = 'bt-ratings-roads';
const CORNERS = 'bt-ratings-corners';
const AREAS = 'bt-ratings-areas';
const ALL = ['bt-ratings-areas-fill', 'bt-ratings-areas-text', 'bt-ratings-corners', 'bt-ratings-roads', 'bt-ratings-score'];
const ROUTE_LAYERS = new Set(['blacktop-route-casing', 'blacktop-route', 'blacktop-pin-route-casing', 'blacktop-pin-route-line']);
const DRIVEN = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']);

const colour = (of: unknown) => ['interpolate', ['linear'], of, ...RATING_STOPS.flat()] as never;
const empty = (): GeoJSON.FeatureCollection => ({ type: 'FeatureCollection', features: [] });

function beforeId(map: MapLibreMap): string | undefined {
  for (const l of map.getStyle()?.layers ?? []) if (ROUTE_LAYERS.has(l.id) || l.type === 'symbol') return l.id;
  return undefined;
}

function add(map: MapLibreMap) {
  if (!map.getSource(AREAS)) map.addSource(AREAS, { type: 'geojson', data: empty() });
  if (!map.getSource(CORNERS)) map.addSource(CORNERS, { type: 'geojson', data: empty() });
  if (!map.getSource(ROADS)) map.addSource(ROADS, { type: 'geojson', data: empty() });
  const under = beforeId(map);
  const score = ['get', 'score'];
  if (!map.getLayer('bt-ratings-areas-fill')) {
    map.addLayer({ id: 'bt-ratings-areas-fill', type: 'fill', source: AREAS, maxzoom: 10.5, filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': colour(score), 'fill-opacity': 0.28 } }, under);
  }
  if (!map.getLayer('bt-ratings-corners')) {
    map.addLayer(
      {
        id: 'bt-ratings-corners', type: 'circle', source: CORNERS, minzoom: 10.5, maxzoom: 12,
        paint: { 'circle-color': colour(score), 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10.5, 2.5, 12, 4], 'circle-blur': 0.5, 'circle-opacity': 0.8 },
      },
      under,
    );
  }
  if (!map.getLayer('bt-ratings-roads')) {
    map.addLayer(
      {
        id: 'bt-ratings-roads', type: 'line', source: ROADS, minzoom: 12,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': colour(score), 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 9], 'line-opacity': 0.75 },
      },
      under,
    );
  }
  const text = { 'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.9)', 'text-halo-width': 1.5 };
  if (!map.getLayer('bt-ratings-areas-text')) {
    map.addLayer({
      id: 'bt-ratings-areas-text', type: 'symbol', source: AREAS, minzoom: 7.5, maxzoom: 10.5, filter: ['==', ['geometry-type'], 'Point'],
      layout: { 'text-field': ['get', 'grade'], 'text-font': ['Noto Sans Bold'], 'text-size': 18 }, paint: text,
    });
  }
  if (!map.getLayer('bt-ratings-score')) {
    map.addLayer({
      id: 'bt-ratings-score', type: 'symbol', source: CORNERS, minzoom: 15,
      layout: { 'text-field': ['to-string', ['get', 'score']], 'text-font': ['Noto Sans Bold'], 'text-size': 11, 'symbol-sort-key': ['-', 0, ['get', 'n']] }, paint: text,
    });
  }
}

function remove(map: MapLibreMap) {
  try {
    for (const id of ALL) if (map.getLayer(id)) map.removeLayer(id);
    for (const id of [AREAS, CORNERS, ROADS]) if (map.getSource(id)) map.removeSource(id);
  } catch {
    /* the map has gone */
  }
}

const DEMO_ROADS = new Set(['secondary', 'tertiary']);

function roadsInView(map: MapLibreMap, classes = DRIVEN): Array<Array<[number, number]>> {
  const out: Array<Array<[number, number]>> = [];
  if (!map.getSource('openmaptiles')) return out;
  for (const f of map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' })) {
    if (!classes.has(String(f.properties?.class))) continue;
    const g = f.geometry;
    if (g.type === 'LineString') out.push(g.coordinates as Array<[number, number]>);
    else if (g.type === 'MultiLineString') for (const l of g.coordinates) out.push(l as Array<[number, number]>);
  }
  return out;
}

export function useRoadRatings(map: MapLibreMap | null, enabled: boolean, visible: boolean, guiding: boolean) {
  useEffect(() => {
    if (!map) return;
    if (!enabled) {
      remove(map);
      return;
    }
    if (!visible) return;
    let cancelled = false;
    let throttle = 0;
    let turn = 0;
    const put = (id: string, features: GeoJSON.Feature[]) => (map.getSource(id) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
    const drawCells = (rows: RatedCell[], zoom: number) => {
      put(
        CORNERS,
        rows.map((c) => {
          const at = cellCentre(c.lat_i, c.lng_i);
          return { type: 'Feature', properties: { score: c.score, n: c.n }, geometry: { type: 'Point', coordinates: [at.lng, at.lat] } };
        }),
      );
      if (zoom < 12 || !map.getSource('openmaptiles')) return;
      put(ROADS, rateLines(roadsInView(map), rows).map(({ line, score }) => ({ type: 'Feature', properties: { score }, geometry: { type: 'LineString', coordinates: line } })));
    };
    const update = async () => {
      if (cancelled) return;
      const b = map.getBounds();
      const box = { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() };
      const zoom = map.getZoom();
      if (zoom < 6) return;
      const mine = ++turn;
      if (zoom < 10.5) {
        const rows = await ratedAreas(box);
        if (cancelled || mine !== turn) return;
        put(
          AREAS,
          rows.flatMap((a): GeoJSON.Feature[] => {
            const s = a.row_i / 10;
            const w = a.col_i / 10;
            const properties = { score: a.score, grade: gradeLetter(a.score) };
            return [
              { type: 'Feature', properties, geometry: { type: 'Polygon', coordinates: [[[w, s], [w + 0.1, s], [w + 0.1, s + 0.1], [w, s + 0.1], [w, s]]] } },
              { type: 'Feature', properties, geometry: { type: 'Point', coordinates: [w + 0.05, s + 0.05] } },
            ];
          }),
        );
        return;
      }
      const rows = isDemoModeActive() ? demoCells(roadsInView(map, DEMO_ROADS)) : await ratedCells(box);
      if (cancelled || mine !== turn) return;
      drawCells(rows.filter((c) => c.lat_i / 2000 >= box.south - 0.01 && c.lat_i / 2000 <= box.north + 0.01 && c.lng_i / 2000 >= box.west - 0.01 && c.lng_i / 2000 <= box.east + 0.01), zoom);
    };
    const onMove = () => {
      if (throttle) return;
      throttle = window.setTimeout(() => {
        throttle = 0;
        void update();
      }, guiding ? 5000 : 1500);
    };
    const cancelReady = whenStyleReady(map, () => {
      add(map);
      map.setPaintProperty('bt-ratings-roads', 'line-opacity', guiding ? 0.4 : 0.75);
      void update();
    });
    map.on('moveend', onMove);
    // The roads' tiles arriving after the ratings did.
    map.once('idle', onMove);
    return () => {
      cancelled = true;
      cancelReady();
      window.clearTimeout(throttle);
      map.off('moveend', onMove);
      map.off('idle', onMove);
    };
  }, [map, enabled, visible, guiding]);
}
