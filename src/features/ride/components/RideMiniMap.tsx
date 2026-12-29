import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_PIXEL_RATIO } from '@/lib/maplibreWorker';
import { loadDarkMapStyle, OPENFREEMAP_DARK_STYLE_URL } from '@/features/map/lib/darkStyle';
import { RouteLine } from '@/features/map/lib/routeLine';
import { whenStyleReady } from '@/features/map/lib/whenStyleReady';
import { useMapLook } from '@/features/map/hooks/useMapLook';
import { getMemberColorStyles } from '@/lib/memberColors';
import { RiderPins } from '@/lib/riderPins';
import { addHazardLayer, setHazardData, useHazards } from '@/features/hazards';
import { isThermal } from '@/lib/thermal';
import { RemoteTrack } from '@/lib/remoteTrack';
import { stillMotion } from '@/lib/livePins';
import { getLastView } from '@/features/map/lib/lastView';

export interface MiniMapMember {
  userId: string;
  name: string;
  accentColor?: string | null;
  lat: number;
  lng: number;
  /** m/s, degrees and when it was heard, to carry them on between updates (lib/remoteTrack). */
  speed?: number | null;
  heading?: number | null;
  at: number;
}

interface Props {
  position: { lat: number; lng: number } | null;
  /** Direction of travel, degrees; the map turns so it points up. */
  heading: number | null;
  zoom: number;
  route: Array<[number, number]> | null;
  /** How far along it the rider is, metres. */
  along: number | null;
  members: MiniMapMember[];
  accent: string;
  /** On screen: the camera only moves while it is. */
  active: boolean;
}

const ROUTE = 'mini-route';
/**
 * The ride screen's mini map (inside RideDial): the Blacktop dark map in a
 * circle, centred on the rider and turned to face the way they're going, with
 * the route being guided along, hazard reports (the big map's own pins) and
 * the other riders in the convoy (on the rim when they're out of view). Not
 * interactive (a tap flips the dial); zoom comes from the dial's buttons.
 * Lazy-loaded, so MapLibre stays out of the ride screen's first load.
 */
export default function RideMiniMap({ position, heading, zoom, route, along, members, accent, active }: Props) {
  const alongRef = useRef(along);
  alongRef.current = along;
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const mapLook = useMapLook(map);
  // Each rider carried on between their updates, as on the big map.
  const pins = useRef(new Map<string, { marker: maplibregl.Marker; track: RemoteTrack; at: { lng: number; lat: number } }>());
  const drawn = useRef<RiderPins | null>(null);
  const roadRef = useRef<RouteLine | null>(null);
  const glideRaf = useRef(0);
  const start = useRef({ position, zoom });

  useEffect(() => {
    if (!box.current) return;
    let cancelled = false;
    let made: maplibregl.Map | null = null;
    void loadDarkMapStyle()
      .catch((): string => OPENFREEMAP_DARK_STYLE_URL)
      .then((style) => {
        if (cancelled || !box.current) return;
        // Before the first fix: where the rider last was on the map, never the middle of the world.
        const last = getLastView();
        const at = start.current.position ?? (last ? { lat: last.lat, lng: last.lng } : null);
        made = new maplibregl.Map({
          container: box.current,
          style,
          center: at ? [at.lng, at.lat] : [0, 20],
          zoom: at ? start.current.zoom : 2,
          interactive: false,
          attributionControl: false,
          pixelRatio: MAP_PIXEL_RATIO,
          fadeDuration: 0,
        });
        setMap(made);
      });
    return () => {
      cancelled = true;
      made?.remove();
      setMap(null);
    };
  }, []);

  // The route line, under everything else.
  useEffect(() => {
    if (!map) return;
    const line = new RouteLine(map, ROUTE, [
      { id: `${ROUTE}-casing`, paint: { 'line-color': '#000', 'line-width': 8, 'line-opacity': 0.6 } },
      { id: ROUTE, paint: { 'line-color': accent, 'line-width': 5 } },
    ]);
    roadRef.current = line;
    // The rider is the middle of the dial, which moves there evenly between fixes.
    const cut = () => void line.ahead(map.getCenter(), alongRef.current, 0);
    const cancel = whenStyleReady(map, () => {
      line.set(route);
      cut();
    });
    map.on('move', cut);
    map.on('moveend', cut);
    return () => {
      cancel();
      map.off('move', cut);
      map.off('moveend', cut);
      line.remove();
      roadRef.current = null;
    };
  }, [map, route, accent]);

  // Hazard reports, drawn exactly as on the Blacktop map (the warning engine already loads the ones round the rider).
  const hazards = useHazards();
  const hazardsRef = useRef(hazards);
  hazardsRef.current = hazards;
  useEffect(() => {
    if (!map) return;
    let remove: (() => void) | null = null;
    const cancel = whenStyleReady(map, () => {
      remove = addHazardLayer(map, () => {});
      // Filled straight away: reports already loaded won't change to fill it later.
      setHazardData(map, hazardsRef.current);
    });
    return () => {
      cancel();
      remove?.();
    };
  }, [map]);
  useEffect(() => {
    if (!map) return;
    return whenStyleReady(map, () => setHazardData(map, hazards));
  }, [map, hazards]);

  // Follow the rider, heading up, at the dial's zoom.
  useEffect(() => {
    if (!map || !active || !position) return;
    map.easeTo({
      center: [position.lng, position.lat],
      zoom,
      ...(heading != null ? { bearing: heading } : {}),
      // Steady from one fix to the next (a second apart): eased in and out it pulsed.
      duration: isThermal() ? 0 : 1000,
      easing: (t) => t,
      essential: true,
    });
  }, [map, active, position?.lat, position?.lng, heading, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  // The other riders, the same pins and names as the big map, smaller.
  useEffect(() => {
    if (!map) return;
    const all = pins.current;
    const made = new RiderPins(map, { small: true, own: () => map.getCenter(), ahead: () => roadRef.current?.road ?? [] });
    drawn.current = made;
    return () => {
      made.remove();
      drawn.current = null;
      all.clear();
    };
  }, [map]);
  useEffect(() => {
    if (!map || !drawn.current) return;
    const keep = new Set(members.map((m) => m.userId));
    pins.current.forEach((p, id) => {
      if (!keep.has(id)) {
        drawn.current?.drop(id);
        pins.current.delete(id);
      }
    });
    for (const m of members) {
      const marker = drawn.current.set(m.userId, { name: m.name, color: getMemberColorStyles(m.accentColor ?? undefined).text }, m);
      let p = pins.current.get(m.userId);
      if (!p) {
        p = { track: new RemoteTrack(), at: m, marker };
        pins.current.set(m.userId, p);
      }
      p.track.setRoute(route);
      p.track.heard(m);
    }
    // Moved every frame until they're all still; with the dial turned over, just put in place.
    cancelAnimationFrame(glideRaf.current);
    const still = !active || stillMotion();
    const step = () => {
      const now = Date.now();
      let busy = false;
      pins.current.forEach((p) => {
        p.at = (still ? p.track.latest : p.track.step(now)) ?? p.at;
        if (!still && !p.track.settled(now)) busy = true;
      });
      placeRef.current();
      if (busy) glideRaf.current = requestAnimationFrame(step);
    };
    step();
  }, [map, members, active, route]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => cancelAnimationFrame(glideRaf.current), []);

  // A rider outside the circle sits on its rim, faded, in their direction (a radar), not lost off the edge.
  const placePins = () => {
    if (!map) return;
    const box = map.getContainer();
    const cx = box.clientWidth / 2;
    const cy = box.clientHeight / 2;
    const rim = Math.min(cx, cy) - 11;
    pins.current.forEach((p, id) => {
      const at: [number, number] = [p.at.lng, p.at.lat];
      const pt = map.project(at);
      const dx = pt.x - cx;
      const dy = pt.y - cy;
      const d = Math.hypot(dx, dy);
      if (d <= rim) {
        p.marker.setLngLat(at);
        p.marker.setOpacity('1');
        drawn.current?.hideTag(id, false);
      } else {
        p.marker.setLngLat(map.unproject([cx + (dx / d) * rim, cy + (dy / d) * rim]));
        p.marker.setOpacity('0.6');
        drawn.current?.hideTag(id, true);
      }
    });
  };
  const placeRef = useRef(placePins);
  placeRef.current = placePins;
  useEffect(() => {
    if (!map) return;
    const onMove = () => placeRef.current();
    map.on('move', onMove);
    return () => {
      map.off('move', onMove);
    };
  }, [map]);

  // MapLibre makes its container position: relative, so it sits in a box that fills this one.
  return (
    <div className="absolute inset-0">
      <div ref={box} className="h-full w-full" />
      {mapLook.day === 'crt' && <div aria-hidden className="map-scanlines" />}
    </div>
  );
}
