import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_PIXEL_RATIO } from '@/lib/maplibreWorker';
import { Flag, MapPin, Search, UserRound, X } from 'lucide-react';
import { loadDarkMapStyle, OPENFREEMAP_DARK_STYLE_URL } from '@/features/map/lib/darkStyle';
import { getLastView, saveLastView } from '@/features/map/lib/lastView';
import { noteLocationGranted } from '@/lib/locationGrant';
import { isThermal } from '@/lib/thermal';
import { RouteLine } from '@/features/map/lib/routeLine';
import { whenStyleReady } from '@/features/map/lib/whenStyleReady';
import { useMapLook } from '@/features/map/hooks/useMapLook';
import { addPinLayers, setMyPins } from '@/features/map/lib/mapPins';
import { applyWaterWordmark } from '@/features/map/lib/waterWordmark';
import { getSavedPOIs } from '@/features/map/lib/poiStore';
import { getRecentLocations } from '@/features/map/lib/placeSearch';
import { useConvoyMembers, useConvoyState } from '@/features/convoy';
import { useProfile } from '@/features/profile';
import { useSettings } from '@/features/settings';
import { useSpeakingUsers } from '@/features/voice';
import { getMemberColorStyles } from '@/lib/memberColors';
import { formatDistance, formatSpeed, getDistanceLabel, getSpeedLabel } from '@/lib/format';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { FollowCam, LivePins, easeBearing, memberSpot, stillMotion } from '@/lib/livePins';
import { RiderTrack } from '@/features/map/lib/riderTrack';
import { PEAK_HIDDEN, usePeaksHidden } from '@/features/ride';
import { RiderSwitch } from '@/features/spectate/components/RiderSwitch';
import { MapSearchBar } from '@/features/map/components/MapSearchBar';
import type { MapSearchResult } from '@/features/map/lib/placeSearch';
import { sendRouteRequest } from '@/features/convoy/lib/routeRequest';
import { PageTips } from '@/features/guide';

/** A passenger who pans away gets the map to themselves for this long after their last touch. */
const HOLD_AFTER_TOUCH_MS = 8000;
/** Moving faster than this (m/s, ~7 mph), the map turns to face the way the bike is going. */
const HEADING_SPEED = 3;
/** Standing still, the camera only follows a move of at least this many metres. */
const MIN_MOVE_M = 15;
const TRAIL_MAX = 900;
const MS_TO_MPH = 2.23694;
/** The passenger's own bike, as one of the things the map can follow. */
const BIKE = 'bike';
/** Who the map was following, so opening it again carries on with them. */
let lastFocus: string = BIKE;
const M_TO_MI = 1 / 1609.34;

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** The accent as a colour MapLibre can use. */
function accentColour() {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  return raw ? `hsl(${raw.split(/\s+/).join(', ')})` : '#f97316';
}

/**
 * The passenger's map, in the spectator screen's look (pages/Spectate): the
 * Blacktop dark map following the bike, tilted, with the bike as the spectate
 * arrow and its trail since the map opened, a shade at the top and bottom
 * edges, and the corners read like the overlay video: who you're riding with
 * and where to at the top, the bike's speed (and the top speed and distance
 * since the map opened) at the bottom. It has the places a rider's map has
 * (nearby, saved, recent; a tap names one) and a pin for every other rider in
 * the convoy, glowing while they talk. It follows while the bike moves,
 * facing the way it's going, gliding between fixes; pinch and the wheel zoom
 * about the middle without breaking the follow, and a pan or a turn hands the
 * map over until the passenger has left it alone for a few seconds. It's an
 * overlay, not a page, so the passenger screen (and its voice chat) stays up
 * underneath; the X or Android's Back closes it.
 *
 * The search button opens the map's own search bar: a place picked there is
 * shown with a card whose Request asks the convoy's leader to go there
 * (convoy/lib/routeRequest); the leader picks Twisty or Direct, or not, and the
 * answer comes back as a toast.
 */
export default function PassengerMap({
  expanded = true,
  onExpand,
  onClose,
  route = null,
  along = null,
}: {
  /** Full screen; otherwise it sits in the passenger screen's top third and a tap opens it. */
  expanded?: boolean;
  onExpand?: () => void;
  onClose: () => void;
  /** The convoy's route still to ride, [lng, lat], drawn under the bike's trail. */
  route?: [number, number][] | null;
  /** How far along it the bike is, metres. */
  along?: number | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const mapLook = useMapLook(map);
  const members = useConvoyMembers();
  const { convoy } = useConvoyState();
  const { user, profile } = useProfile();
  /** Searching for a place to ask the leader to go to, and the place picked (the camera holds on it meanwhile). */
  const [searching, setSearching] = useState(false);
  const [pick, setPick] = useState<MapSearchResult | null>(null);
  const pickRef = useRef(false);
  pickRef.current = !!pick || searching;
  const [here, setHere] = useState<{ lat: number; lng: number } | null>(null);
  const { settings } = useSettings();
  const speaking = useSpeakingUsers();
  const peaksHidden = usePeaksHidden();
  const pins = useRef(new Map<string, { marker: maplibregl.Marker; el: HTMLDivElement }>());
  const [speed, setSpeed] = useState<number | null>(null);
  /** The same in m/s, for the pins' loop. */
  const speedRef = useRef<number | null>(null);
  const [maxSpeed, setMaxSpeed] = useState(0);
  const [distance, setDistance] = useState(0);
  const [focus, setFocus] = useState(lastFocus);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  const touchedAtRef = useRef(0);
  const routeLineRef = useRef<RouteLine | null>(null);
  const alongRef = useRef(along);
  alongRef.current = along;

  const leader = convoy.members.find((m) => m.isLeader);
  const destination = convoy.destination;

  // Places: the same pins as a rider's map, and the water drawn as the wordmark.
  useEffect(() => {
    if (!map) return;
    let removePins: (() => void) | null = null;
    const refreshMine = () => setMyPins(map, getSavedPOIs(), getRecentLocations());
    const cancel = whenStyleReady(map, () => {
      try {
        applyWaterWordmark(map, accentColour());
        removePins = addPinLayers(map, accentColour(), (p) => toast(p.name, p.address ? { description: p.address } : undefined));
        refreshMine();
      } catch (err) {
        if (/not done loading/i.test(String((err as Error)?.message ?? err))) throw err;
        console.warn('[PassengerMap] Pins unavailable:', err);
      }
    });
    return () => {
      cancel();
      removePins?.();
    };
  }, [map]);

  // One loop moves every pin and the camera (lib/livePins): the bike from this phone's own fixes, the
  // others carried on between their updates, along the convoy's route when they're on it.
  const cam = useRef<FollowCam | null>(null);
  const bikeRef = useRef<{ marker: maplibregl.Marker; track: RiderTrack; turn: number } | null>(null);
  const [livePins] = useState(
    () =>
      new LivePins((t, dt) => {
        const b = bikeRef.current;
        let busy = false;
        let bikeAt: { lat: number; lng: number } | null = null;
        if (b?.track.hasFix) {
          bikeAt = stillMotion() ? b.track.latest! : b.track.step(t);
          const facing = b.track.heading;
          if (facing != null) b.turn = easeBearing(b.turn, facing, dt || 0.016, 0.3);
          b.marker.setLngLat([bikeAt.lng, bikeAt.lat]).setRotation(b.turn);
          b.marker.getElement().classList.toggle('spectate-marker-dir', facing != null);
          busy = !stillMotion() && !b.track.settled(t);
          if (routeLineRef.current?.ahead(bikeAt, alongRef.current, stillMotion() ? 0 : (speedRef.current ?? 0))) busy = true;
        }
        if (pickRef.current || Date.now() - touchedAtRef.current < HOLD_AFTER_TOUCH_MS) {
          cam.current?.letGo();
          return busy;
        }
        const who = focusRef.current;
        const at = who === BIKE ? bikeAt : (livePins.at(who) ?? bikeAt);
        const heading = who === BIKE || !livePins.at(who) ? (b?.track.heading ?? null) : livePins.heading(who);
        return (at && cam.current?.step(at, heading, dt)) || busy;
      }),
  );
  useEffect(() => livePins.setRoute(route), [livePins, route]);
  // Left alone after a pan, or following someone else: the camera takes over again even with nothing moving.
  useEffect(() => {
    livePins.kick();
    const t = window.setInterval(livePins.kick, 1000);
    return () => window.clearInterval(t);
  }, [livePins, focus]);

  // Every other rider in the convoy, as on a rider's map: their first letter in their colour, glowing while they talk.
  useEffect(() => {
    if (!map) return;
    const shown = members.filter(
      (m): m is typeof m & { currentLat: number; currentLng: number } =>
        m.userId !== user?.id && Number.isFinite(m.currentLat) && Number.isFinite(m.currentLng),
    );
    const keep = new Set(shown.map((m) => m.userId));
    pins.current.forEach((p, id) => {
      if (!keep.has(id)) {
        p.marker.remove();
        livePins.drop(id);
        pins.current.delete(id);
      }
    });
    for (const m of shown) {
      let p = pins.current.get(m.userId);
      if (!p) {
        // MapLibre positions the outer box by its transform, so the badge (and its speaking scale) is inside it.
        const box = document.createElement('div');
        const el = document.createElement('div');
        el.className = 'flex h-8 w-8 items-center justify-center rounded-full border-2 text-[13px] font-bold transition-transform cursor-pointer';
        box.appendChild(el);
        box.addEventListener('click', () => setFocus(m.userId));
        p = { el, marker: new maplibregl.Marker({ element: box }).setLngLat([m.currentLng, m.currentLat]).addTo(map) };
        pins.current.set(m.userId, p);
      }
      livePins.heard(m.userId, p.marker, memberSpot(m));
      const c = getMemberColorStyles(m.accentColor);
      const talking = speaking.has(m.userId);
      p.el.textContent = (m.name.trim()[0] || '?').toUpperCase();
      p.el.style.backgroundColor = c.bg;
      p.el.style.borderColor = c.border;
      p.el.style.color = c.text;
      const followed = m.userId === focus;
      p.el.style.boxShadow = followed ? '0 0 0 3px white, 0 0 0 6px rgb(0 0 0 / 0.5)' : talking ? c.glow : 'none';
      p.el.style.transform = followed || talking ? 'scale(1.15)' : 'scale(1)';
    }
  }, [map, members, speaking, user?.id, focus, livePins]);

  useEffect(() => {
    const all = pins.current;
    return () => {
      all.forEach((p) => p.marker.remove());
      all.clear();
    };
  }, []);

  // The map, the bike's arrow and trail, and the follow.
  useEffect(() => {
    if (!box.current) return;
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    let watchId: number | null = null;
    let last: { lat: number; lng: number } | null = null;
    const trail: [number, number][] = [];
    const start = getLastView();

    void loadDarkMapStyle()
      .catch((): string => OPENFREEMAP_DARK_STYLE_URL)
      .then((style) => {
        if (cancelled || !box.current) return;
        map = new maplibregl.Map({
          container: box.current,
          style,
          center: start ? [start.lng, start.lat] : [0, 20],
          zoom: start ? Math.max(start.zoom, 14) : 2,
          pitch: 45,
          pixelRatio: MAP_PIXEL_RATIO,
          attributionControl: false,
          pitchWithRotate: false,
          fadeDuration: isThermal() ? 0 : 300,
        });
        setMap(map);
        cam.current = new FollowCam(map);
        // Zooming keeps the bike in the middle, so it never takes the map off the follow.
        map.touchZoomRotate.enable({ around: 'center' });
        map.scrollZoom.enable({ around: 'center' });
        const hold = (e: { originalEvent?: unknown }) => {
          if (e.originalEvent) touchedAtRef.current = Date.now();
        };
        map.on('dragstart', hold);
        map.on('rotatestart', hold);
        whenStyleReady(map, () => {
          if (!map || map.getSource('passenger-trail')) return;
          map.addSource('passenger-trail', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: trail } } });
          map.addLayer({
            id: 'passenger-trail',
            type: 'line',
            source: 'passenger-trail',
            layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': accentColour(), 'line-width': 4, 'line-opacity': 0.85 },
          });
        });

        watchId = navigator.geolocation.watchPosition(
          (pos) => {
            noteLocationGranted();
            if (!map) return;
            const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
            setHere(here);
            const mps = pos.coords.speed;
            const moving = (mps ?? 0) >= HEADING_SPEED;
            if (mps != null && Number.isFinite(mps)) {
              speedRef.current = mps;
              const mph = mps * MS_TO_MPH;
              setSpeed(mph);
              setMaxSpeed((m) => Math.max(m, mph));
            }
            const first = !last;
            if (!bikeRef.current) {
              const el = document.createElement('div');
              el.className = 'spectate-marker';
              el.innerHTML = '<span></span>';
              const marker = new maplibregl.Marker({ element: el, rotationAlignment: 'map', subpixelPositioning: true }).setLngLat([here.lng, here.lat]).addTo(map);
              bikeRef.current = { marker, track: new RiderTrack(), turn: pos.coords.heading ?? 0 };
              // Far from where the map opened: there at once, not a glide across the country.
              if (!pickRef.current && focusRef.current === BIKE) map.jumpTo({ center: [here.lng, here.lat], ...(map.getZoom() < 12 ? { zoom: 15.5 } : {}) });
            }
            bikeRef.current.track.fix(here.lat, here.lng, Date.now(), mps, pos.coords.heading, pos.coords.accuracy);
            livePins.kick();
            if (!first && !moving && last && metres(last, here) < MIN_MOVE_M) return;
            if (last) setDistance((d) => d + metres(last!, here) * M_TO_MI);
            last = here;

            // The bike's trail.
            trail.push([here.lng, here.lat]);
            if (trail.length > TRAIL_MAX) trail.shift();
            (map.getSource('passenger-trail') as maplibregl.GeoJSONSource | undefined)?.setData({
              type: 'Feature',
              properties: {},
              geometry: { type: 'LineString', coordinates: trail },
            });
            saveLastView({ ...here, zoom: map.getZoom() });
          },
          () => {
            /* no fix: the map stays where it opened */
          },
          { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 },
        );
      });

    return () => {
      cancelled = true;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      livePins.stop();
      cam.current?.remove();
      cam.current = null;
      bikeRef.current?.marker.remove();
      bikeRef.current = null;
      map?.remove();
      map = null;
      setMap(null);
    };
  }, []);

  // The convoy's route still to ride: cut at the bike's arrow by the pins' loop.
  useEffect(() => {
    if (!map) return;
    const cancel = whenStyleReady(map, () => {
      const line = new RouteLine(map, 'passenger-route', [{ id: 'passenger-route', paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.55 } }], 'passenger-trail');
      line.set(route);
      // Guided, there's no line behind the bike at all; the trail is for a ride with no route.
      if (map.getLayer('passenger-trail')) map.setLayoutProperty('passenger-trail', 'visibility', route?.length ? 'none' : 'visible');
      routeLineRef.current = line;
      livePins.kick();
    });
    return () => {
      cancel();
      routeLineRef.current?.remove();
      routeLineRef.current = null;
    };
  }, [map, route, livePins]);

  // Opened or put back in its slot: the map fills its new box, and anything half done goes.
  useEffect(() => {
    if (!expanded) {
      setSearching(false);
      setPick(null);
    }
    const t = window.setTimeout(() => map?.resize(), 0);
    return () => window.clearTimeout(t);
  }, [expanded, map]);

  // The place picked: a pin on it, and the camera on it until Back or Request.
  useEffect(() => {
    if (!map || !pick) return;
    const el = document.createElement('div');
    el.innerHTML = '<div class="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-white bg-[hsl(var(--accent))] shadow-lg"><span class="block h-2.5 w-2.5 rounded-full bg-white"></span></div>';
    const marker = new maplibregl.Marker({ element: el, anchor: 'bottom' }).setLngLat([pick.lng, pick.lat]).addTo(map);
    map.easeTo({ center: [pick.lng, pick.lat], zoom: Math.max(map.getZoom(), 14), duration: isThermal() ? 0 : 900, essential: true });
    return () => {
      marker.remove();
    };
  }, [map, pick]);

  const leaderName = leader && leader.userId !== user?.id ? leader.name : null;
  const request = async () => {
    if (!pick || !user?.id) return;
    const sent = await sendRouteRequest(user.id, profile.name || tr("Your passenger"), { name: pick.name, address: pick.address, lat: pick.lat, lng: pick.lng });
    if (!sent) {
      toast.error(tr("Couldn't send that. Try again in a moment."));
      return;
    }
    toast.success(tr("Asked {0} to go to {1}", [leaderName ?? tr("the leader"), pick.name]));
    setPick(null);
    touchedAtRef.current = 0;
  };

  // Android's back button closes the top dialog by sending Escape (NativeBridge).
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A place or the search up: Back takes that away first.
      if (pick) setPick(null);
      else if (searching) setSearching(false);
      else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, pick, searching, expanded]);

  const speedUnit = getSpeedLabel(settings.speedUnit);
  const riders = convoy.members.length;
  // The bike first, then every other rider with a position: the arrows move between them.
  const others = members.filter((m) => m.userId !== user?.id && Number.isFinite(m.currentLat) && Number.isFinite(m.currentLng));
  const order = [BIKE, ...others.map((m) => m.userId)];
  const focusKey = order.includes(focus) ? focus : BIKE;
  const followed = others.find((m) => m.userId === focusKey) ?? null;
  useEffect(() => {
    lastFocus = focusKey;
  }, [focusKey]);
  const step = (by: number) => {
    const i = order.indexOf(focusKey);
    setFocus(order[(i + by + order.length) % order.length]);
    touchedAtRef.current = 0;
  };
  // What the corners show: the bike's own figures, or the followed rider's (as the convoy has them).
  const shownSpeed = followed ? followed.currentSpeed ?? null : speed;
  const shownMax = followed ? followed.topSpeed ?? null : peaksHidden ? null : maxSpeed;
  const shownDistance = followed ? followed.distanceDriven ?? 0 : distance;

  return (
    <div
      role={expanded ? 'dialog' : undefined}
      data-state={expanded ? 'open' : undefined}
      aria-label={tr("Map")}
      className={cn('bg-background map-shell passenger-map', expanded ? 'fixed inset-0 z-[150]' : 'relative h-full w-full overflow-hidden rounded-3xl border border-border/60')}
    >
      {/* MapLibre makes its container position: relative, so the map sits in a box that fills this one. */}
      <div className="absolute inset-0">
        <div ref={box} className="h-full w-full" />
        {mapLook.day === 'crt' && <div aria-hidden className="map-scanlines" />}
      </div>

      {/* In its slot: the bike's live speed in a small card, and a tap anywhere opens it full screen. */}
      {!expanded && (
        <>
          {shownSpeed != null && (
            <div className="pointer-events-none absolute top-2 left-2 z-10 rounded-xl frost-accent border px-2.5 py-1.5 text-white">
              <p className="font-mono font-bold leading-none text-2xl">
                {formatSpeed(shownSpeed, settings.speedUnit)}
                <span className="text-[10px] font-semibold text-white/70 ml-1">{speedUnit}</span>
              </p>
            </div>
          )}
          {leader && (
            <p className="pointer-events-none absolute top-2 right-2 z-10 hidden max-w-[55%] truncate rounded-lg bg-black/55 px-2 py-1 text-[11px] font-semibold text-white/90 short:block [@media(max-height:620px)]:block">{tr("{0}'s convoy", [leader.name])}</p>
          )}
          <button type="button" data-tip="pillion-map" onClick={onExpand} aria-label={tr("Open the map")} className="absolute inset-0 z-20" />
          <p className="pointer-events-none absolute bottom-1 right-2 z-10 text-[8px] text-white/45">{tr("© OpenStreetMap, OpenFreeMap")}</p>
        </>
      )}

      {expanded && (
      <>
      {/* Edge shade so the corners read over any map, as on the spectator screen. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{ background: 'linear-gradient(to bottom, rgb(0 0 0 / 0.7), transparent 22%, transparent 70%, rgb(0 0 0 / 0.8))' }}
      />

      {/* Top: whose convoy, where to, close (out of the way while searching) */}
      <div className={cn(searching && "invisible")} >
      <div className="absolute top-[calc(0.75rem+var(--safe-top))] left-[calc(1rem+var(--safe-left))] right-[calc(1rem+var(--safe-right))] flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80">
            <UserRound className="w-3 h-3" />
            {tr("Passenger")}
          </p>
          <RiderSwitch name={followed ? followed.name : tr("Your bike")} index={order.indexOf(focusKey)} total={order.length} onStep={step} />
          <p className="text-xs text-white/80 truncate">{leader ? tr("{0}'s convoy", [leader.name]) : tr("Convoy")}</p>
          {destination?.name && (
            <p className="flex items-center gap-1 text-xs text-white/80 truncate">
              <Flag className="w-3 h-3 text-accent flex-shrink-0" />
              {destination.name}
            </p>
          )}
          {riders > 1 && <p className="text-[11px] text-white/60">{tr("{0} riders", [riders])}</p>}
        </div>
        <div className="flex gap-2 flex-shrink-0">
          {leaderName && (
            <button
              type="button"
              onClick={() => {
                setPick(null);
                setSearching(true);
              }}
              aria-label={tr("Ask the leader to go somewhere")}
              data-tip="pillion-request"
              className="h-12 w-12 rounded-2xl frost-accent flex items-center justify-center touch-target"
            >
              <Search className="w-5 h-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Back to ride")}
            className="h-12 w-12 rounded-2xl frost-accent flex items-center justify-center touch-target"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      </div>

      {/* The map's own search bar, over the top: a place picked there gets a card with Request. In landscape the
          same 22rem column as on a rider's map (its suggestions run sideways out of it), close pinned top right. */}
      {searching && (
        <>
        <div className="absolute z-20 top-[calc(0.75rem+var(--safe-top))] left-[calc(1rem+var(--safe-left))] right-[calc(1rem+var(--safe-right)+3.5rem)] short:right-auto short:w-[22rem]">
          <div className="min-w-0">
            <MapSearchBar
              inline
              autoFocus
              map={map}
              userLocation={here}
              countryCode={null}
              onSelect={(r) => {
                setSearching(false);
                setPick(r);
              }}
              // A saved route: asking for where it ends.
              onRoute={(r) => {
                setSearching(false);
                setPick({ id: `route:${r.id}`, name: r.to.name, address: r.to.address ?? '', lat: r.to.lat, lng: r.to.lng });
              }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSearching(false)}
          aria-label={tr("Close search")}
          className="absolute z-20 top-[calc(0.75rem+var(--safe-top))] right-[calc(1rem+var(--safe-right))] h-12 w-12 rounded-2xl frost-accent flex items-center justify-center touch-target"
        >
          <X className="w-5 h-5" />
        </button>
        </>
      )}

      {/* The place picked: where, how far, and Request (the leader picks Twisty or Direct). */}
      {pick && (
        <div className="absolute z-20 bottom-[calc(1.5rem+var(--safe-bottom))] left-[calc(1rem+var(--safe-left))] right-[calc(1rem+var(--safe-right))] mx-auto max-w-md rounded-3xl frost-accent border p-4 shadow-2xl animate-slide-up">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-accent/15 flex items-center justify-center shrink-0">
              <MapPin className="w-5 h-5 text-accent" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-base font-semibold leading-tight truncate">{pick.name}</p>
              {pick.address && <p className="text-xs text-muted-foreground truncate">{pick.address}</p>}
              {here && (
                <p className="text-xs text-muted-foreground font-mono mt-0.5">
                  {`${formatDistance(metres(here, pick) * M_TO_MI, settings.distanceUnit)} ${getDistanceLabel(settings.distanceUnit)}`}
                </p>
              )}
            </div>
          </div>
          <div className="mt-3 grid grid-cols-[auto_1fr] gap-2">
            <button
              type="button"
              onClick={() => {
                setPick(null);
                touchedAtRef.current = 0;
              }}
              className="h-12 px-4 rounded-2xl border border-border text-sm font-medium"
            >
              {tr("Back")}
            </button>
            <button type="button" onClick={() => void request()} className="h-12 rounded-2xl bg-accent text-accent-foreground font-semibold truncate px-3">
              {leaderName ? tr("Ask {0} to go here", [leaderName]) : tr("Request")}
            </button>
          </div>
        </div>
      )}

      {/* Bottom: the bike's speed, and since the map opened its top speed and distance */}
      {shownSpeed != null && !pick && (
        <div className="absolute bottom-[calc(1rem+var(--safe-bottom))] left-[calc(1rem+var(--safe-left))] right-[calc(1rem+var(--safe-right))] flex items-end justify-between gap-4 text-white pointer-events-none">
          <div>
            <p className="font-mono font-bold leading-none text-6xl short:text-5xl">
              {formatSpeed(shownSpeed, settings.speedUnit)}
              <span className="text-sm font-semibold text-white/70 ml-1">{speedUnit}</span>
            </p>
            <p className="text-[11px] uppercase tracking-widest text-white/70 mt-1 font-mono">
              {tr("Max")} {shownMax == null ? PEAK_HIDDEN : `${formatSpeed(shownMax, settings.speedUnit)} ${speedUnit}`}
            </p>
          </div>
          <div className="text-right font-mono">
            <p className="text-[9px] uppercase tracking-widest text-white/60">{tr("Distance")}</p>
            <p className="text-lg font-bold leading-tight">{`${formatDistance(shownDistance, settings.distanceUnit)} ${getDistanceLabel(settings.distanceUnit)}`}</p>
          </div>
        </div>
      )}

      {/* Its own tip, the first time a passenger with a leader to ask opens the map. */}
      {leaderName && !searching && !pick && (
        <PageTips page="pillion-request" tips={[{ target: '[data-tip="pillion-request"]', text: tr("Search for somewhere and ask the leader to go there. They pick twisty or direct.") }]} />
      )}

      <p className="absolute bottom-[calc(0.15rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 z-10 text-[9px] text-white/40 pointer-events-none whitespace-nowrap">
        {tr("Map © OpenStreetMap contributors, OpenFreeMap")}
      </p>
      </>
      )}
    </div>
  );
}
