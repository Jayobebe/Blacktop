import { isNativeApp } from '@/lib/platform';
import { shareFileNative } from '@/lib/nativeShare';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import '@/lib/maplibreWorker';
import { Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Image as ImageIcon, X, Play, Pause, Download, Rewind, SkipBack, LocateFixed, Move3d } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useSettings, ACCENT_COLORS } from '@/features/settings';
import { loadDarkMapStyle } from '@/features/map';
import { useProfile } from '@/features/profile';
import { formatDistance, formatDuration, formatSpeed, getSpeedLabel } from '@/lib/format';
import { convertWebmToMp4 } from '@/lib/convertToMp4';
import type { RideSession } from '@/types/blacktop';
import { buildFlyoverFrames, flyoverParts, FlyoverFrame, trackAt } from '../lib/flyover';
import { convoyReplayFor } from '../lib/convoyReplay';
import { convoyCamera, convoyMoments, layAlong, orderAt, OwnLine, riderAt, type ReplayRider } from '../lib/convoyReplayMaths';
import { FALLBACK_MEMBER_COLORS } from '@/lib/memberColors';
import { milesText } from '@/lib/units';
import { roadMatchForRide, withRoadMatch, type RoadMatch } from '../lib/roadMatch';
import { placeAt, placesAlongRide, type RidePlace } from '../lib/rideNames';
import { roadGapsForRide, withRoadGaps, type RoadGap } from '../lib/roadGaps';
import { tr } from '@/lib/i18n';
import { PixelLoader } from '@/components/PixelLoader';
import { PageTips } from '@/features/guide';
import { SensorLook, SENSOR_LOOKS, type SensorLookId } from '@/lib/sensorLook';
import { isThermal } from '@/lib/thermal';
import { useExperience } from '@/features/experience';
import { photoBlob, placedPhotos } from '../lib/ridePhotoStore';
import { gradeColour } from '@/lib/climbs';
import { placeLabels, type Box, type Label } from '../lib/labelPlacement';
import { Users } from 'lucide-react';
import { heightText } from '@/lib/units';
import { routeRelief } from '../lib/flyoverRelief';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/dark';
// Free, key-less global DEM (Terrarium encoding) hosted by AWS Open Data.
const TERRAIN_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/** The picture's layout size (everything is drawn in these units)... */
const CANVAS_W = 1280;
const CANVAS_H = 720;
/** ...and its pixels, 1920 × 1080: the map renders at exactly that (no shrinking a bigger picture down, which on
 * phones dropped thin roads), and the video is made at it. */
const OUT_SCALE = 1.5;
const OUT_W = CANVAS_W * OUT_SCALE;
const OUT_H = CANVAS_H * OUT_SCALE;
const FPS = 30;
/** Terrain only for rides with this much climb between their lowest and highest ground (lib/flyoverRelief). */
const RELIEF_M = 60;

const DURATIONS = [10, 15, 30, 60] as const;
/** How fast it plays on screen, and how fast the downloaded video runs (percent of the length chosen). */
const RATES = [0.5, 1, 2, 4] as const;
const VIDEO_SPEEDS = [100, 125, 150, 175, 200] as const;
/** The chase camera: what a download always uses, and where the on-screen camera starts. */
const CHASE = { zoom: 15.6, pitch: 62 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** The look last picked for flyovers (lib/sensorLook); until one is, the live map's look (Settings → Map look). */
const LOOK_KEY = 'blacktop_flyover_look';
function savedLook(): SensorLookId | null {
  try {
    const v = localStorage.getItem(LOOK_KEY) as SensorLookId | null;
    return v && SENSOR_LOOKS.includes(v) ? v : null;
  } catch {
    return null;
  }
}
const LOOK_LABEL: Record<SensorLookId, () => string> = {
  normal: () => tr("Normal"),
  infrared: () => tr("Infrared"),
  nightvision: () => tr("Night vision"),
  crt: () => tr("CRT"),
  noir: () => tr("Noir"),
};
/** How long a photo is held up as the ride gets to it (s). */
const PHOTO_S = 2.2;
/** Longest the flyover waits for the map's tiles in one go. */
const HOLD_S = 1.5;
/** The basemap's own tiles in view are in (terrain can keep filling in behind). */
function basemapLoaded(map: MapLibreMap) {
  try {
    return map.getSource('openmaptiles') ? map.isSourceLoaded('openmaptiles') : map.areTilesLoaded();
  } catch {
    return true;
  }
}

/** The phone's own H.264 encoder for 1920 × 1080 at 30 fps, if it has one (WebCodecs); else null. */
async function pickEncoder(): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42002a']) {
    const config: VideoEncoderConfig = { codec, width: OUT_W, height: OUT_H, bitrate: 12_000_000, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } };
    try {
      if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
    } catch {
      /* the next one */
    }
  }
  return null;
}

/** Once the map has drawn this frame with its tiles in (the basemap's and terrain's; four seconds at most). */
function mapDrawn(map: MapLibreMap): Promise<void> {
  return new Promise((resolve) => {
    const giveUp = performance.now() + 4000;
    let timer = 0;
    const check = () => {
      let tilesIn = true;
      try {
        tilesIn = map.areTilesLoaded();
      } catch {
        /* drawn as it is */
      }
      if ((tilesIn && !map.isMoving()) || performance.now() > giveUp) {
        map.off('render', check);
        window.clearInterval(timer);
        resolve();
      }
    };
    // A frame with nothing new to draw fires no render: look again shortly.
    timer = window.setInterval(check, 120);
    map.on('render', check);
    map.triggerRepaint();
  });
}

interface RideFlyoverProps {
  ride: RideSession;
  onClose: () => void;
}

export function RideFlyover({ ride: opened, onClose }: RideFlyoverProps) {
  // The ride as it was opened: what's looked up while it plays (its roads, its towns) is saved on the stored one,
  // and a new copy part-way would start the replay, or a video being made, again.
  const [ride] = useState(opened);
  const { settings } = useSettings();
  const { profile } = useProfile();
  const { canLean } = useExperience();
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const frameIndexRef = useRef(0);
  // Where playback is, in frames (a fraction between two of them), how fast and which way it's going.
  const posRef = useRef(0);
  const rateRef = useRef(1);
  const dirRef = useRef<1 | -1>(1);
  /** A download is always the chase camera, whatever the rider has done with theirs. */
  const chaseRef = useRef(false);
  /** The rider's own camera: locked on the marker (turned and tilted round it) or let go to roam. */
  const camRef = useRef({ lock: true, zoom: CHASE.zoom, pitch: CHASE.pitch, turn: 0 });
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; angle: number } | null>(null);
  const redrawRef = useRef<(() => void) | null>(null);
  // The towns along the ride, for the corner: saved on the ride, else looked up now (filling in as they come).
  const placesRef = useRef<RidePlace[]>(ride.places ?? []);
  useEffect(() => {
    let live = true;
    void placesAlongRide(ride, (p) => {
      if (live) placesRef.current = p;
    }).then((p) => {
      if (live && p.length) placesRef.current = p;
    });
    return () => {
      live = false;
    };
  }, [ride]);
  /** The place in the corner and when it last changed (it fades in when it does). */
  const shownPlaceRef = useRef<{ name: string | null; at: number }>({ name: null, at: 0 });
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingResolveRef = useRef<((b: Blob | null) => void) | null>(null);

  // A long ride is watched, and downloaded, in parts of a quarter of an hour (null: the whole ride).
  const parts = useMemo(() => flyoverParts((ride.gpsPoints ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))), [ride]);
  const [partIndex, setPartIndex] = useState<number | null>(() => (parts.length > 1 ? 0 : null));
  const part = partIndex == null ? null : (parts[partIndex] ?? null);
  /** Parts saved so far when they're all being downloaded, one after another. */
  const [allParts, setAllParts] = useState<number | null>(null);
  const [duration, setDuration] = useState<number>(() => (parts.length > 1 ? 30 : 10));
  // Sensor looks: the map's picture through one WebGL pass (never under Thermal mode).
  const thermal = isThermal();
  const [look, setLookState] = useState<SensorLookId>(() => (thermal ? 'normal' : (savedLook() ?? settings.mapLook)));
  const lookRef = useRef(look);
  lookRef.current = look;
  const sensorRef = useRef<SensorLook | null>(null);
  useEffect(() => () => {
    sensorRef.current?.dispose();
    sensorRef.current = null;
  }, []);
  const setLook = (v: SensorLookId) => {
    setLookState(v);
    lookRef.current = v;
    try {
      localStorage.setItem(LOOK_KEY, v);
    } catch {
      /* kept for this time only */
    }
    if (!rafRef.current) redrawRef.current?.();
  };
  // The photos taken on the ride: held up as the replay gets to each (lib/ridePhotoStore; the clock of the ride stops
  // meanwhile), and small on the map where they were taken.
  const [photos, setPhotos] = useState<Array<{ at: number; image: ImageBitmap; lat: number; lng: number }>>([]);
  const [showPhotos, setShowPhotos] = useState(true);
  /** The photo up now, and how far through being held it is (0 to 1). */
  const holdRef = useRef<{ photo: number; t: number } | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [rate, setRate] = useState<number>(1);
  const [reverse, setReverse] = useState(false);
  const [locked, setLocked] = useState(true);
  const [videoSpeed, setVideoSpeed] = useState<number>(100);
  const [recording, setRecording] = useState(false);
  const recordingRef = useRef(false);
  recordingRef.current = recording;
  const [convertProgress, setConvertProgress] = useState<number | null>(null);

  const accentColor = useMemo(() => {
    const c = ACCENT_COLORS.find(a => a.id === settings.accentColor) ?? ACCENT_COLORS[0];
    return `hsl(${c.hsl})`;
  }, [settings.accentColor]);

  // Everyone else who was in the convoy and agreed to be (lib/convoyReplay).
  const [riders, setRiders] = useState<ReplayRider[]>([]);
  useEffect(() => {
    if (!ride.convoyWith?.length) return;
    let live = true;
    void convoyReplayFor(ride.id).then((r) => live && setRiders(r));
    return () => {
      live = false;
    };
  }, [ride]);
  /** The camera holds everyone near rather than this rider alone (in the video too). */
  const [everyone, setEveryone] = useState(true);
  const everyoneRef = useRef(everyone);
  everyoneRef.current = everyone;

  // Gaps in the GPS (an iPhone's web app gets no fixes with the screen locked) filled with the road between,
  // so the flyover follows the roads rather than straight lines; the map waits for them (8 s at most).
  const [gaps, setGaps] = useState<RoadGap[] | null>(() => ride.roadGaps ?? (ride.roadChecked ? [] : null));
  useEffect(() => {
    if (gaps) return;
    let live = true;
    const giveUp = window.setTimeout(() => live && setGaps([]), 8000);
    void roadGapsForRide(ride)
      .catch(() => [] as RoadGap[])
      .then((g) => {
        window.clearTimeout(giveUp);
        if (live) setGaps((cur) => cur ?? g);
      });
    return () => {
      live = false;
      window.clearTimeout(giveUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride]);
  // The fixes snapped onto the roads they were on (roadMatch), so the pin and trail keep to the roads; asked
  // once a ride alongside the gaps, the map waiting for it the same 8 s at most (undefined: still asking).
  // A long ride's a part at a time: the whole of one was dozens of requests before it could be shown.
  const [match, setMatch] = useState<RoadMatch | null | undefined>(() => ride.roadMatch);
  const [matchFor, setMatchFor] = useState<number | null | undefined>(undefined);
  /** The part's roads are still being asked for. */
  const settling = !ride.roadMatch && matchFor !== partIndex;
  useEffect(() => {
    if (ride.roadMatch) return;
    let live = true;
    // The first answer wins: one that comes after giving up would start the replay again.
    const take = (m: RoadMatch | null) => {
      if (!live) return;
      live = false;
      setMatch((had) => m ?? had ?? null);
      setMatchFor(partIndex);
    };
    const giveUp = window.setTimeout(() => take(null), 8000);
    void roadMatchForRide(ride, part)
      .catch(() => null)
      .then((m) => {
        window.clearTimeout(giveUp);
        take(m);
      });
    return () => {
      live = false;
      window.clearTimeout(giveUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride, partIndex]);
  const points = useMemo(
    () =>
      gaps && match !== undefined
        ? withRoadGaps(withRoadMatch(ride.gpsPoints ?? [], match).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)), gaps)
        : [],
    [ride, gaps, match],
  );

  useEffect(() => {
    const list = placedPhotos(ride);
    if (!list.length || points.length < 2) return;
    let live = true;
    const made: ImageBitmap[] = [];
    void Promise.all(
      list.map(async (p) => {
        const blob = await photoBlob(p);
        const image = blob ? await createImageBitmap(blob).catch(() => null) : null;
        if (!image) return null;
        made.push(image);
        const on = trackAt(points, p.at!);
        return { at: p.at!, image, lat: on.lat, lng: on.lng };
      }),
    ).then((all) => {
      if (live) setPhotos(all.filter((x): x is NonNullable<typeof x> => !!x));
    });
    return () => {
      live = false;
      made.forEach((m) => m.close());
      setPhotos([]);
    };
  }, [ride, points]);

  const frames = useMemo(
    () =>
      buildFlyoverFrames(points, {
        durationSec: duration,
        fps: FPS,
        leanSamples: ride.leanSamples,
        gForceSamples: ride.gForceSamples,
        from: part?.[0],
        to: part?.[1],
      }),
    [ride, points, duration, part],
  );
  /** The convoy on this ride's own roads, each rider in a colour of their own. */
  const convoy = useMemo(() => {
    if (!riders.length || points.length < 2) return null;
    const own = new OwnLine(points);
    const mine = (ACCENT_COLORS.find((a) => a.id === settings.accentColor) ?? ACCENT_COLORS[0]).hsl;
    const taken = new Set([mine]);
    const list = riders.map((r) => {
      const hsl = r.color && !taken.has(r.color) ? r.color : (FALLBACK_MEMBER_COLORS.find((c) => !taken.has(c.hsl))?.hsl ?? '0 0% 80%');
      taken.add(hsl);
      return { ...r, color: `hsl(${hsl})`, points: layAlong(r.points, own) };
    });
    return { own, riders: list, moments: convoyMoments(list, own) };
  }, [riders, points, settings.accentColor]);
  const group = useMemo(
    () => (convoy && frames.length ? convoyCamera(convoy.riders, frames, points[0].timestamp, { fps: FPS, maxZoom: CHASE.zoom, fitPx: 420 }) : null),
    [convoy, frames, points],
  );
  /** Where each photo of this part comes up, in frames. */
  const photoStops = useMemo(() => {
    if (!showPhotos || frames.length < 2 || !points.length) return [];
    const t0 = points[0].timestamp;
    const first = frames[0].elapsed;
    const last = frames[frames.length - 1].elapsed;
    return photos
      .map((p, photo) => {
        const elapsed = (p.at - t0) / 1000;
        if (elapsed < first - 1 || elapsed > last + 1) return null;
        const f = frames.findIndex((x) => x.elapsed >= elapsed);
        // Never the very last frame, so it's up before the replay ends.
        return { photo, frame: clamp(f < 0 ? frames.length - 2 : f, 1, frames.length - 2) };
      })
      .filter((x): x is { photo: number; frame: number } => !!x);
  }, [photos, frames, points, showPhotos]);

  /** Where the part starts in the track: its trail is drawn from there. */
  const trailFrom = useMemo(() => {
    if (!part) return 0;
    const i = points.findIndex((p) => p.timestamp >= part[0]);
    return Math.max(0, i - 1);
  }, [points, part]);

  const routeCoords = useMemo(() => points.map(p => [p.lng, p.lat] as [number, number]), [points]);
  const coordsRef = useRef(routeCoords);
  coordsRef.current = routeCoords;
  const hasCoords = routeCoords.length >= 2;

  const rideStartTs = ride.gpsPoints?.[0]?.timestamp ?? 0;

  // ---- Map setup -----------------------------------------------------------
  useEffect(() => {
    const routeCoords = coordsRef.current;
    if (!mapContainerRef.current || mapRef.current || routeCoords.length < 2) return;

    // The same dark basemap as the Blacktop map (contrast lifted), so replays match.
    let cancelled = false;
    // Hilly or not, worked out while the style loads.
    const relief = routeRelief(routeCoords);
    void loadDarkMapStyle().catch(() => STYLE_URL).then((style) => {
    if (cancelled || !mapContainerRef.current) return;
    const map = new maplibregl.Map({
      pixelRatio: isThermal() ? 1 : OUT_SCALE,
      container: mapContainerRef.current,
      style,
      center: routeCoords[0],
      zoom: 15.5,
      pitch: 62,
      bearing: 0,
      attributionControl: false,
      interactive: false,
      canvasContextAttributes: { preserveDrawingBuffer: true, antialias: true },
      fadeDuration: 0,
    });
    mapRef.current = map;

    map.on('load', () => {
      try {
        map.addSource('flyover-dem', {
          type: 'raster-dem',
          tiles: [TERRAIN_TILES],
          tileSize: 256,
          encoding: 'terrarium',
          maxzoom: 14,
          attribution: 'Terrain: AWS Terrain Tiles',
        });
        // Only where there are hills to show (flyoverRelief: on phones the roads' colours flickered with it).
        void relief.then((m) => {
          if (cancelled || mapRef.current !== map || (m !== null && m < RELIEF_M)) return;
          try {
            map.setTerrain({ source: 'flyover-dem', exaggeration: 1.4 });
          } catch {
            /* flat it is */
          }
        });
      } catch (e) {
        console.warn('[Flyover] terrain unavailable', e);
      }

      // 3D buildings from the OpenMapTiles schema the base style already ships.
      try {
        if (map.getSource('openmaptiles') && !map.getLayer('flyover-buildings')) {
          map.addLayer({
            id: 'flyover-buildings',
            type: 'fill-extrusion',
            source: 'openmaptiles',
            'source-layer': 'building',
            minzoom: 13,
            paint: {
              'fill-extrusion-color': '#2b2b31',
              'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
              'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
              'fill-extrusion-opacity': 0.85,
            },
          });
        }
      } catch (e) {
        console.warn('[Flyover] buildings unavailable', e);
      }

      map.addSource('flyover-route-full', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: routeCoords } },
      });
      map.addLayer({
        id: 'flyover-route-full',
        type: 'line',
        source: 'flyover-route-full',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-opacity': 0.18, 'line-width': 4 },
      });

      // The convoy's last minute and a half, each rider in their colour, under this rider's own line.
      map.addSource('flyover-convoy', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'flyover-convoy',
        type: 'line',
        source: 'flyover-convoy',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 5, 'line-opacity': 0.75 },
      });

      map.addSource('flyover-route', {
        type: 'geojson',
        data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [routeCoords[0]] } },
      });
      map.addLayer({
        id: 'flyover-route-glow',
        type: 'line',
        source: 'flyover-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': accentColor, 'line-opacity': 0.35, 'line-width': 14, 'line-blur': 8 },
      });
      map.addLayer({
        id: 'flyover-route-line',
        type: 'line',
        source: 'flyover-route',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': accentColor, 'line-width': 5 },
      });

      // Paused, nothing redraws the picture by itself: when the map draws again (the camera was moved, or
      // tiles and terrain arrived), copy it across.
      map.on('render', () => {
        if (!rafRef.current) redrawRef.current?.();
      });

      setReady(true);
    });
    });

    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
    };
    // Made once: another part, or the line moved onto its roads, only changes what's drawn on it (below).
  }, [hasCoords, accentColor]);

  useEffect(() => {
    if (!ready || !hasCoords) return;
    const src = mapRef.current?.getSource('flyover-route-full') as maplibregl.GeoJSONSource | undefined;
    src?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: routeCoords } });
  }, [ready, routeCoords, hasCoords]);

  // ---- Frame compositing ---------------------------------------------------
  /** Each label's bearing round its pin and where it has got to (lib/labelPlacement). */
  const seatsRef = useRef({ kept: new Map<string, number>(), at: new Map<string, { x: number; y: number }>(), ts: 0 });
  const drawStatCard = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      x: number,
      y: number,
      title: string,
      lines: Array<[string, string]>,
      color: string,
      scale: number,
      box: Box,
    ) => {
      // Drawn at `scale` (bigger as the camera zooms in), beside its pin with a line to it.
      ctx.save();
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2 * scale;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(clamp(x, box.x, box.x + box.w), clamp(y, box.y, box.y + box.h));
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.translate(box.x, box.y);
      ctx.scale(scale, scale);
      const [bx, by, boxW, boxH, padding] = [0, 0, box.w / scale, box.h / scale, 12];

      ctx.fillStyle = 'rgba(10, 10, 10, 0.82)';
      ctx.beginPath();
      ctx.roundRect(bx, by, boxW, boxH, 10);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = color;
      ctx.font = 'bold 16px system-ui';
      ctx.fillText(title, bx + padding, by + padding - 2);

      let ly = by + padding + 20;
      for (const [label, value] of lines) {
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '13px system-ui';
        ctx.fillText(label, bx + padding, ly);
        ctx.fillStyle = 'white';
        ctx.font = 'bold 14px monospace';
        ctx.textAlign = 'right';
        ctx.fillText(value, bx + boxW - padding, ly - 1);
        ctx.textAlign = 'left';
        ly += 20;
      }

      // Rider pin
      ctx.restore();
      ctx.save();
      ctx.beginPath();
      ctx.arc(x, y, 7 * scale, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    },
    [],
  );

  const composite = useCallback(
    (frame: FlyoverFrame) => {
      const map = mapRef.current;
      const canvas = canvasRef.current;
      if (!map || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Drawn in layout units onto the 1920 × 1080 picture.
      ctx.setTransform(canvas.width / CANVAS_W, 0, 0, canvas.height / CANVAS_H, 0, 0);
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
      let picture: CanvasImageSource = map.getCanvas();
      if (lookRef.current !== 'normal') {
        if (!sensorRef.current) sensorRef.current = new SensorLook(OUT_W, OUT_H);
        picture = sensorRef.current.render(map.getCanvas(), lookRef.current, performance.now() / 1000) ?? picture;
      }
      ctx.drawImage(picture, 0, 0, CANVAS_W, CANVAS_H);

      // Header — ride name, and the town the rider is in at this moment of the ride.
      const place = placeAt(placesRef.current, frame.elapsed);
      const shown = shownPlaceRef.current;
      if (place !== shown.name) shownPlaceRef.current = { name: place, at: performance.now() };
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.beginPath();
      ctx.roundRect(28, 24, 300, place ? 84 : 58, 10);
      ctx.fill();
      ctx.textBaseline = 'top';
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '13px system-ui';
      ctx.fillText(tr("RIDE OVERVIEW"), 44, 34);
      ctx.fillStyle = 'white';
      ctx.font = 'bold 20px system-ui';
      ctx.fillText(ride.name || formatDuration(ride.duration), 44, 52);
      if (place) {
        // A new town fades in over a third of a second.
        const fadeIn = Math.min(1, (performance.now() - shownPlaceRef.current.at) / 350);
        ctx.globalAlpha = fadeIn;
        ctx.fillStyle = accentColor;
        ctx.beginPath();
        ctx.arc(50, 87, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'white';
        ctx.font = '600 16px system-ui';
        ctx.fillText(place, 62, 78, 250);
        ctx.globalAlpha = 1;
      }

      const speedLabel = getSpeedLabel(settings.speedUnit);
      // What the rider has switched on, as everywhere else: speed with speed focus, lean only on a vehicle that leans.
      const lines: Array<[string, string]> = [];
      if (settings.speedFocusEnabled && ride.passenger?.peaks !== false) lines.push([tr("Speed"), `${Math.round(formatSpeed(frame.speed, settings.speedUnit))} ${speedLabel}`]);
      lines.push([tr("Dist"), formatDistance(frame.distance, settings.distanceUnit)]);
      lines.push([tr("Time"), formatDuration(Math.round(frame.elapsed))]);
      if (canLean && settings.leanAngleEnabled && !ride.passenger) lines.push([tr("Lean"), `${Math.abs(Math.round(frame.lean))}°`]);
      if (settings.gForceEnabled && !ride.passenger) lines.push(['G', `${(frame.gForce || 0).toFixed(1)}G`]);

      // The cards grow as the camera zooms in on the rider (and shrink a little zoomed out). On screen they're
      // also drawn bigger for the canvas being shrunk to the phone's width; a download keeps them as they are.
      const zoomScale = clamp(2 ** ((map.getZoom() - CHASE.zoom) * 0.6), 0.75, 2.4);
      const onScreen = recordingRef.current ? 1 : clamp((CANVAS_W / Math.max(1, canvas.clientWidth)) * 0.45, 1, 2);
      const cardScale = zoomScale * onScreen;

      const self = map.project([frame.lng, frame.lat]);
      // The convoy first, so the rider's own card is on top: a pin and a name tag each, tags kept clear of each other.
      const ts = (points[0]?.timestamp ?? rideStartTs) + frame.elapsed * 1000;
      const me = profile.name.trim() || tr("You");
      const k = clamp(cardScale, 1, 1.5);
      ctx.font = 'bold 16px system-ui';
      let cardW = ctx.measureText(me).width;
      ctx.font = '14px system-ui';
      for (const [label, value] of lines) cardW = Math.max(cardW, ctx.measureText(`${label}  ${value}`).width + 24);
      const labels: Label[] = [{ id: 'me', x: self.x, y: self.y, r: 7 * cardScale, w: (cardW + 24) * cardScale, h: (42 + lines.length * 20) * cardScale }];
      ctx.font = `600 ${15 * k}px system-ui`;
      for (const r of convoy?.riders ?? []) {
        const at = riderAt(r.points, ts);
        if (!at) continue;
        const pt = map.project([at.lng, at.lat]);
        if (pt.x < -20 || pt.x > CANVAS_W + 20 || pt.y < -20 || pt.y > CANVAS_H + 20) continue;
        labels.push({ id: r.id, x: pt.x, y: pt.y, r: 8 * k, w: ctx.measureText(r.name).width + 20 * k, h: 26 * k });
      }
      // The road on screen, two and a half seconds of video ahead and one behind: labels keep off it.
      const first = frames[0]?.elapsed ?? 0;
      const here = Math.round(((frame.elapsed - first) / Math.max(1, (frames[frames.length - 1]?.elapsed ?? 1) - first)) * (frames.length - 1));
      const road = (from: number, to: number, step: number) => {
        const out: [number, number][] = [];
        for (let i = from; i !== to; i += step) {
          const f = frames[here + i];
          if (!f) break;
          const p = map.project([f.lng, f.lat]);
          const was = out[out.length - 1];
          if (was) out.push([(was[0] + p.x) / 2, (was[1] + p.y) / 2]);
          out.push([p.x, p.y]);
        }
        return out;
      };
      const rideMs = ((frames[frames.length - 1]?.elapsed ?? 1) - first) * 1000;
      const seats = placeLabels(labels, {
        width: CANVAS_W,
        height: CANVAS_H,
        ahead: road(3, 75, 3),
        behind: road(-3, -30, -3),
        taken: [
          { x: 28, y: 24, w: 300, h: 84 },
          // The caption, while there is one.
          ...(convoy?.moments.some((m) => ts >= m.t && ts - m.t < (rideMs / Math.max(1, frames.length)) * FPS * 2.5) ? [{ x: CANVAS_W / 2 - 210, y: CANVAS_H - 142, w: 420, h: 64 }] : []),
          ...(convoy ? [{ x: CANVAS_W - 248, y: 24, w: 220, h: 38 + (convoy.riders.length + 1) * 26 }] : []),
        ],
        kept: seatsRef.current.kept,
      });
      // They swing round to a new place rather than jump there; after a scrub or a pause, straight to it.
      const step = Math.abs(ts - seatsRef.current.ts);
      const pace = frames.length > 1 ? rideMs / frames.length : 1000;
      const glide = step > 0 && step < pace * 12 ? 1 - Math.exp(-step / pace / 5) : 1;
      const boxes = new Map<string, Box>();
      for (const l of labels) {
        const want = seats.get(l.id)!;
        const was = seatsRef.current.at.get(l.id) ?? { x: want.x + want.w / 2 - l.x, y: want.y + want.h / 2 - l.y };
        const off = { x: was.x + (want.x + want.w / 2 - l.x - was.x) * glide, y: was.y + (want.y + want.h / 2 - l.y - was.y) * glide };
        seatsRef.current.at.set(l.id, off);
        boxes.set(l.id, { x: l.x + off.x - l.w / 2, y: l.y + off.y - l.h / 2, w: l.w, h: l.h });
      }
      seatsRef.current.ts = ts;
      for (const l of labels.slice(1)) {
        const r = convoy!.riders.find((c) => c.id === l.id)!;
        const b = boxes.get(l.id)!;
        ctx.strokeStyle = r.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(l.x, l.y);
        ctx.lineTo(clamp(l.x, b.x, b.x + b.w), clamp(l.y, b.y, b.y + b.h));
        ctx.stroke();
        ctx.fillStyle = 'rgba(10, 10, 10, 0.82)';
        ctx.beginPath();
        ctx.roundRect(b.x, b.y, b.w, b.h, 8 * k);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'white';
        ctx.font = `600 ${15 * k}px system-ui`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(r.name, b.x + b.w / 2, b.y + b.h / 2 + 0.5);
        ctx.beginPath();
        ctx.arc(l.x, l.y, l.r, 0, Math.PI * 2);
        ctx.fillStyle = r.color;
        ctx.fill();
        ctx.strokeStyle = 'white';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      drawStatCard(ctx, self.x, self.y, me, lines, accentColor, cardScale, boxes.get('me')!);

      if (convoy) {
        // The convoy in its order on the road, top right.
        const who = (id: string) => (id === 'me' ? { name: me, color: accentColor } : convoy.riders.find((r) => r.id === id)!);
        const order = orderAt(convoy.riders, convoy.own, ts);
        if (order.length > 1) {
          const W = 220;
          const H = 38 + order.length * 26;
          const x0 = CANVAS_W - 28 - W;
          ctx.fillStyle = 'rgba(0,0,0,0.55)';
          ctx.beginPath();
          ctx.roundRect(x0, 24, W, H, 10);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          ctx.font = '13px system-ui';
          ctx.fillText(tr("CONVOY"), x0 + 14, 34);
          order.forEach((o, i) => {
            const y = 56 + i * 26;
            const r = who(o.id);
            ctx.fillStyle = r.color;
            ctx.beginPath();
            ctx.arc(x0 + 20, y + 9, 5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = 'white';
            ctx.font = `${o.id === 'me' ? 700 : 500} 16px system-ui`;
            ctx.fillText(r.name, x0 + 34, y, W - 48);
          });
        }
        // What just happened, for two and a half seconds of the video.
        const second = pace * FPS;
        const said = [...convoy.moments].reverse().find((m) => ts >= m.t && ts - m.t < second * 2.5);
        if (said) {
          const k = Math.min(1, (ts - said.t) / (second * 0.25), (said.t + second * 2.5 - ts) / (second * 0.35));
          const text =
            said.kind === 'lead'
              ? said.id === 'me'
                ? tr("You're at the front")
                : tr("{0} at the front", [who(said.id).name])
              : said.kind === 'split'
                ? tr("Split up: {0} apart", [milesText(said.metres / 1609.344)])
                : tr("Back together");
          ctx.globalAlpha = clamp(k, 0, 1);
          ctx.font = 'bold 26px system-ui';
          const w = Math.min(ctx.measureText(text).width, 640) + 48;
          const y = CANVAS_H - 136 + (1 - clamp(k, 0, 1)) * 14;
          ctx.fillStyle = 'rgba(0,0,0,0.7)';
          ctx.beginPath();
          ctx.roundRect(CANVAS_W / 2 - w / 2, y, w, 52, 12);
          ctx.fill();
          ctx.strokeStyle = said.kind === 'lead' ? who(said.id).color : accentColor;
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.fillStyle = 'white';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, CANVAS_W / 2, y + 27, 640);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.globalAlpha = 1;
        }
      }

      // Photos: small where they were taken, and the one being held up, on its print.
      if (showPhotos && photos.length) {
        const s = 46 * zoomScale;
        photos.forEach((p, i) => {
          if (holdRef.current?.photo === i) return;
          const pt = map.project([p.lng, p.lat]);
          if (pt.x < -s || pt.x > CANVAS_W + s || pt.y < -s || pt.y > CANVAS_H + s) return;
          const cut = Math.min(p.image.width, p.image.height);
          ctx.fillStyle = '#fff';
          ctx.beginPath();
          ctx.roundRect(pt.x - s / 2, pt.y - s - 10, s, s, 6);
          ctx.fill();
          ctx.drawImage(p.image, (p.image.width - cut) / 2, (p.image.height - cut) / 2, cut, cut, pt.x - s / 2 + 3, pt.y - s - 7, s - 6, s - 6);
        });
        const hold = holdRef.current;
        const held = hold ? photos[hold.photo] : null;
        if (hold && held) {
          const ease = (x: number) => 1 - (1 - clamp(x, 0, 1)) ** 3;
          // Up out of the pin, held, and back down into it.
          const k = Math.min(ease(hold.t / 0.2), ease((1 - hold.t) / 0.16));
          const fit = Math.min(720 / held.image.width, 440 / held.image.height);
          const w = held.image.width * fit;
          const h = held.image.height * fit;
          const x = self.x + (CANVAS_W / 2 - self.x) * k;
          const y = self.y + (CANVAS_H / 2 - 10 - self.y) * k;
          ctx.save();
          ctx.globalAlpha = 0.45 * k;
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
          ctx.globalAlpha = 1;
          ctx.translate(x, y);
          ctx.rotate(((hold.photo % 2 ? 2.5 : -2.5) + (1 - k) * 14) * (Math.PI / 180));
          ctx.scale(Math.max(0.04, k), Math.max(0.04, k));
          ctx.shadowColor = 'rgba(0,0,0,0.6)';
          ctx.shadowBlur = 30;
          ctx.fillStyle = '#f6f4ef';
          ctx.fillRect(-w / 2 - 16, -h / 2 - 16, w + 32, h + 72);
          ctx.shadowBlur = 0;
          ctx.drawImage(held.image, -w / 2, -h / 2, w, h);
          ctx.fillStyle = '#26241f';
          ctx.font = '600 22px system-ui';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const when = new Date(held.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          ctx.fillText([place, when].filter(Boolean).join(' · '), 0, h / 2 + 30, w);
          ctx.restore();
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
        }
      }

      // The ride's heights (ride/lib/rideHeights): a strip in the bottom-left corner, coloured by how steep,
      // the part ridden lit and the rest faint, a dot where the rider is with the height there.
      const elev = ride.elevation;
      if (elev && elev.ele.length > 2 && elev.max - elev.min >= 20 && ride.distance > 0) {
        const W = 300;
        const H = 64;
        const x0 = 28;
        const y0 = CANVAS_H - 24 - H - 26;
        const k = clamp(frame.distance / ride.distance, 0, 1);
        const n = elev.ele.length;
        const span = Math.max(1, elev.max - elev.min);
        const px = (i: number) => x0 + 12 + ((W - 24) * i) / (n - 1);
        const py = (m: number) => y0 + 30 + (H - 36) * (1 - (m - elev.min) / span);
        ctx.fillStyle = 'rgba(0,0,0,0.55)';
        ctx.beginPath();
        ctx.roundRect(x0, y0, W, H + 26, 10);
        ctx.fill();
        const at = k * (n - 1);
        for (let i = 1; i < n; i++) {
          const grade = ((elev.ele[i] - elev.ele[i - 1]) / Math.max(1, elev.step)) * 100;
          ctx.globalAlpha = i - 1 < at ? 1 : 0.3;
          ctx.fillStyle = gradeColour(grade);
          ctx.beginPath();
          ctx.moveTo(px(i - 1), y0 + H + 14);
          ctx.lineTo(px(i - 1), py(elev.ele[i - 1]));
          ctx.lineTo(px(i), py(elev.ele[i]));
          ctx.lineTo(px(i), y0 + H + 14);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        const lo = Math.floor(at);
        const here = elev.ele[lo] + (elev.ele[Math.min(n - 1, lo + 1)] - elev.ele[lo]) * (at - lo);
        ctx.fillStyle = 'white';
        ctx.strokeStyle = 'rgba(0,0,0,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px(at), py(here), 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.font = '13px system-ui';
        ctx.fillText(tr("ELEVATION"), x0 + 12, y0 + 9);
        ctx.textAlign = 'right';
        ctx.fillStyle = 'white';
        ctx.font = 'bold 15px system-ui';
        ctx.fillText(heightText(here), x0 + W - 12, y0 + 8);
        ctx.textAlign = 'left';
      }

      // Progress bar
      const progress = frames.length ? frameIndexRef.current / (frames.length - 1) : 0;
      ctx.fillStyle = 'rgba(255,255,255,0.2)';
      ctx.fillRect(0, CANVAS_H - 6, CANVAS_W, 6);
      ctx.fillStyle = accentColor;
      ctx.fillRect(0, CANVAS_H - 6, CANVAS_W * progress, 6);
    },
    [accentColor, canLean, convoy, drawStatCard, frames, photos, points, profile.name, ride, rideStartTs, settings, showPhotos],
  );

  const lastRouteIndexRef = useRef(-1);

  /** The camera and the ride so far for a frame (the picture is made from the map once it has drawn). */
  const placeFrame = useCallback(
    (frame: FlyoverFrame) => {
      const map = mapRef.current;
      if (!map) return;
      const cam = camRef.current;
      const g = everyoneRef.current ? frame.group : undefined;
      const center: [number, number] = [frame.lng + (g?.dLng ?? 0), frame.lat + (g?.dLat ?? 0)];
      const back = g ? g.zoom - CHASE.zoom : 0;
      if (chaseRef.current) map.jumpTo({ center, bearing: frame.bearing, pitch: CHASE.pitch, zoom: CHASE.zoom + back });
      else if (cam.lock) map.jumpTo({ center, bearing: frame.bearing + cam.turn, pitch: cam.pitch, zoom: cam.zoom + back });
      if (convoy) {
        const ts = (points[0]?.timestamp ?? 0) + frame.elapsed * 1000;
        const features = convoy.riders.flatMap((r) => {
          const at = riderAt(r.points, ts);
          if (!at) return [];
          const line: [number, number][] = [[at.lng, at.lat]];
          for (let i = at.i; i >= 0 && r.points[i].t > ts - 90_000 && !(r.points[i].gap && i < at.i); i--) line.push([r.points[i].lng, r.points[i].lat]);
          return line.length > 1 ? [{ type: 'Feature' as const, properties: { color: r.color }, geometry: { type: 'LineString' as const, coordinates: line } }] : [];
        });
        (map.getSource('flyover-convoy') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
      }
      // Let go, the camera stays wherever the rider put it and the marker rides through the view.
      // Route geometry only needs updating when we pass a new GPS vertex —
      // re-uploading it every animation frame is what made playback stutter.
      // Nor for every vertex of a long ride seen whole: its line is thousands of points, taken apart again each time.
      const every = Math.max(1, Math.floor(frames.length ? (points.length - trailFrom) / 2500 : 1));
      if (Math.abs(frame.index - lastRouteIndexRef.current) >= every || lastRouteIndexRef.current < 0) {
        lastRouteIndexRef.current = frame.index;
        const src = map.getSource('flyover-route') as maplibregl.GeoJSONSource | undefined;
        if (src) {
          src.setData({
            type: 'Feature',
            properties: {},
            geometry: { type: 'LineString', coordinates: routeCoords.slice(trailFrom, Math.max(trailFrom + 2, frame.index + 2)) },
          });
        }
      }
    },
    [routeCoords, trailFrom, frames.length, points, convoy],
  );
  const applyFrame = useCallback(
    (frame: FlyoverFrame) => {
      placeFrame(frame);
      composite(frame);
    },
    [placeFrame, composite],
  );

  /** Continuous sample between keyframes so playback isn't locked to 30 steps/s. */
  const frameAt = useCallback(
    (t: number): FlyoverFrame => {
      const i = Math.min(frames.length - 1, Math.floor(t));
      const j = Math.min(frames.length - 1, i + 1);
      const f = t - i;
      const a = frames[i];
      const b = frames[j];
      const mix = (x: number, y: number) => x + (y - x) * f;
      const elapsed = mix(a.elapsed, b.elapsed);
      // The pin exactly on the track at that moment (frames are seconds of riding apart on a fast video).
      const on = trackAt(points, (points[0]?.timestamp ?? 0) + elapsed * 1000);
      return {
        lat: on.lat,
        lng: on.lng,
        bearing: mix(a.bearing, b.bearing),
        index: on.index,
        elapsed,
        speed: mix(a.speed, b.speed),
        distance: mix(a.distance, b.distance),
        lean: mix(a.lean, b.lean),
        gForce: mix(a.gForce, b.gForce),
        group: group ? { dLat: mix(group[i].dLat, group[j].dLat), dLng: mix(group[i].dLng, group[j].dLng), zoom: mix(group[i].zoom, group[j].zoom) } : undefined,
      };
    },
    [frames, points, group],
  );

  const stopLoop = useCallback(() => {
    holdRef.current = null;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  /** Another photo at the same moment, after one. */
  const nextPhoto = useCallback(
    (after: number, frame: number): { photo: number; t: number } | null => {
      const same = photoStops.filter((s) => Math.abs(s.frame - frame) < 0.001);
      const i = same.findIndex((s) => s.photo === after);
      return i >= 0 && same[i + 1] ? { photo: same[i + 1].photo, t: 0 } : null;
    },
    [photoStops],
  );

  const runLoop = useCallback(
    (onDone?: () => void) => {
      if (!frames.length) return;
      lastRouteIndexRef.current = -1;
      let last = performance.now();
      let lastShown = 0;
      /** Seconds the current wait for tiles may still last (see below). */
      let holdLeft = HOLD_S;
      const end = frames.length - 1;
      const tick = (now: number) => {
        const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
        last = now;
        // At a car's pace the camera outruns the map: areas whose tiles haven't arrived draw as the bare
        // background, and copying those frames made the picture flash darker and lighter. Hold still (the last
        // good picture stays up) until the basemap in view has loaded, for a moment at most each time.
        const map = mapRef.current;
        if (map && !basemapLoaded(map)) {
          if (holdLeft > 0) {
            holdLeft -= dt;
            rafRef.current = requestAnimationFrame(tick);
            return;
          }
        } else {
          holdLeft = HOLD_S;
        }
        // A photo being held up: the ride waits.
        if (holdRef.current) {
          const t = holdRef.current.t + (dt * Math.max(1, rateRef.current)) / PHOTO_S;
          holdRef.current = t >= 1 ? nextPhoto(holdRef.current.photo, posRef.current) : { ...holdRef.current, t };
          applyFrame(frameAt(posRef.current));
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        const was = posRef.current;
        const raw = posRef.current + dirRef.current * rateRef.current * FPS * dt;
        const reached = dirRef.current > 0 ? photoStops.find((s) => s.frame > was && s.frame <= raw) : undefined;
        if (reached) holdRef.current = { photo: reached.photo, t: 0 };
        const at = clamp(reached ? reached.frame : raw, 0, end);
        posRef.current = at;
        frameIndexRef.current = Math.floor(at);
        applyFrame(frameAt(at));
        const done = !reached && (dirRef.current > 0 ? raw >= end : raw <= 0);
        // The scrubber follows a few times a second, not every frame.
        if (done || now - lastShown > 120) {
          lastShown = now;
          setPos(at);
        }
        if (done) {
          rafRef.current = null;
          setPlaying(false);
          onDone?.();
          return;
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [applyFrame, frameAt, frames, nextPhoto, photoStops],
  );

  /** Draw wherever playback is now (after a scrub, or the camera being moved while paused). */
  const redraw = useCallback(() => {
    if (!frames.length) return;
    applyFrame(frameAt(clamp(posRef.current, 0, frames.length - 1)));
  }, [applyFrame, frameAt, frames]);
  redrawRef.current = () => {
    if (frames.length) composite(frameAt(clamp(posRef.current, 0, frames.length - 1)));
  };

  // Draw the first frame as soon as the map is ready (and again from the start when the length changes).
  useEffect(() => {
    if (ready && frames.length) {
      stopLoop();
      setPlaying(false);
      posRef.current = 0;
      frameIndexRef.current = 0;
      lastRouteIndexRef.current = -1;
      setPos(0);
      applyFrame(frameAt(0));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, frames, group]);

  useEffect(() => () => stopLoop(), [stopLoop]);

  const play = (dir: 1 | -1) => {
    stopLoop();
    const end = frames.length - 1;
    // Play from the end starts over; rewind at the start has nowhere to go.
    if (dir > 0 && posRef.current >= end) posRef.current = 0;
    if (dir < 0 && posRef.current <= 0) return setPlaying(false);
    dirRef.current = dir;
    setReverse(dir < 0);
    setPlaying(true);
    runLoop();
  };

  const handlePlay = () => {
    if (playing && !reverse) {
      stopLoop();
      setPlaying(false);
      return;
    }
    play(1);
  };

  const handleRewind = () => {
    if (playing && reverse) {
      stopLoop();
      setPlaying(false);
      return;
    }
    play(-1);
  };

  const handleRestart = () => {
    stopLoop();
    setPlaying(false);
    posRef.current = 0;
    frameIndexRef.current = 0;
    setPos(0);
    redraw();
  };

  const handleRate = () => {
    const next = RATES[(RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length];
    rateRef.current = next;
    setRate(next);
  };

  const handleScrub = (value: number) => {
    stopLoop();
    setPlaying(false);
    posRef.current = value;
    frameIndexRef.current = Math.floor(value);
    setPos(value);
    redraw();
  };

  const handleLock = () => {
    const cam = camRef.current;
    cam.lock = !cam.lock;
    // Letting go keeps the view as it is; locking on again keeps the zoom the rider had.
    const map = mapRef.current;
    if (map) cam.zoom = clamp(map.getZoom(), 10, 18.5);
    if (cam.lock && map) cam.pitch = clamp(map.getPitch(), 0, 78);
    setLocked(cam.lock);
    redraw();
  };

  // ---- The rider's hand on the camera ---------------------------------------
  // The map itself is off screen at the video's size (what's seen is the picture made from it), so the gestures
  // are read here and handed to it: one finger turns and tilts round the marker (or slides the map once let go),
  // two fingers zoom and turn, the wheel zooms.
  const perPixel = () => CANVAS_W / (canvasRef.current?.getBoundingClientRect().width || CANVAS_W);
  const zoomBy = (dz: number) => {
    const cam = camRef.current;
    cam.zoom = clamp(cam.zoom + dz, 10, 18.5);
    if (!cam.lock) mapRef.current?.setZoom(cam.zoom);
  };
  const turnBy = (deg: number) => {
    const cam = camRef.current;
    if (cam.lock) cam.turn += deg;
    else mapRef.current?.setBearing((mapRef.current?.getBearing() ?? 0) + deg);
  };
  const measurePinch = () => {
    const [a, b] = [...pointersRef.current.values()];
    return { dist: Math.hypot(b.x - a.x, b.y - a.y), angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI };
  };
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (recording || !ready) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    pinchRef.current = pointersRef.current.size === 2 ? measurePinch() : null;
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const before = pointersRef.current.get(e.pointerId);
    if (!before || recording) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const k = perPixel();
    const cam = camRef.current;
    if (pointersRef.current.size === 1) {
      const dx = (e.clientX - before.x) * k;
      const dy = (e.clientY - before.y) * k;
      if (cam.lock) {
        cam.turn += dx * 0.25;
        cam.pitch = clamp(cam.pitch - dy * 0.2, 0, 78);
      } else {
        mapRef.current?.panBy([-dx, -dy], { animate: false });
      }
    } else if (pointersRef.current.size === 2 && pinchRef.current) {
      const now = measurePinch();
      if (pinchRef.current.dist > 0 && now.dist > 0) zoomBy(Math.log2(now.dist / pinchRef.current.dist));
      let twist = now.angle - pinchRef.current.angle;
      if (twist > 180) twist -= 360;
      if (twist < -180) twist += 360;
      turnBy(-twist);
      pinchRef.current = now;
    }
    if (!rafRef.current) redraw();
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    pinchRef.current = null;
  };
  const onWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (recording || !ready) return;
    zoomBy(-e.deltaY * 0.0025);
    if (!rafRef.current) redraw();
  };

  /** Closing mid-export stops it. */
  const exportStopRef = useRef(false);
  useEffect(() => () => {
    exportStopRef.current = true;
  }, []);

  /**
   * The video made frame by frame: each frame's camera is set, the map is left to draw it with its tiles in,
   * the picture is made and handed to the phone's own encoder stamped at its own time (30 a second), so the
   * video is smooth however slowly the phone draws. Filming the screen as it played (the old way, still the
   * fallback) kept only the frames a phone managed in time, about 7 a second on one, through a recorder that
   * gave a quarter of the quality asked for.
   */
  const renderVideo = async (config: VideoEncoderConfig): Promise<Blob | null> => {
    const map = mapRef.current;
    const canvas = canvasRef.current;
    if (!map || !canvas) return null;
    const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width: OUT_W, height: OUT_H, frameRate: FPS }, fastStart: 'in-memory' });
    let failed: unknown = null;
    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (e) => {
        failed = e;
      },
    });
    encoder.configure(config);
    const end = frames.length - 1;
    const step = videoSpeed / 100;
    // Each frame of the video: where the ride is, and the photo held up over it.
    const plan: Array<{ at: number; hold: { photo: number; t: number } | null }> = [];
    const holdFrames = Math.round(PHOTO_S * FPS);
    let due = [...photoStops];
    for (let i = 0; i <= Math.floor(end / step); i++) {
      const at = Math.min(end, i * step);
      plan.push({ at, hold: null });
      for (const s of due.filter((x) => x.frame <= at)) for (let k = 1; k < holdFrames; k++) plan.push({ at, hold: { photo: s.photo, t: k / holdFrames } });
      due = due.filter((x) => x.frame > at);
    }
    const count = plan.length;
    lastRouteIndexRef.current = -1;
    exportStopRef.current = false;
    for (let i = 0; i < count; i++) {
      if (exportStopRef.current || failed) break;
      const { at, hold } = plan[i];
      holdRef.current = hold;
      posRef.current = at;
      frameIndexRef.current = Math.floor(at);
      const frame = frameAt(at);
      // Nothing moves under a photo: the map's picture is the one it already has.
      if (!hold) {
        placeFrame(frame);
        await mapDrawn(map);
      }
      composite(frame);
      const picture = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(picture, { keyFrame: i % (FPS * 2) === 0 });
      picture.close();
      while (encoder.encodeQueueSize > 4) await new Promise((r) => setTimeout(r, 5));
      if (i % 5 === 0) {
        setConvertProgress(Math.round((i / count) * 100));
        setPos(at);
      }
    }
    holdRef.current = null;
    if (exportStopRef.current) {
      encoder.close();
      return null;
    }
    await encoder.flush();
    encoder.close();
    if (failed) throw failed;
    muxer.finalize();
    return new Blob([target.buffer], { type: 'video/mp4' });
  };

  const saveVideo = async (mp4: Blob) => {
    // Parts are numbered in order, so an editor lines them up to be joined.
    const n = partIndex == null ? '' : `-part-${String(partIndex + 1).padStart(2, '0')}-of-${String(parts.length).padStart(2, '0')}`;
    const base = (ride.name || 'ride').replace(/[/\\?%*:|"<>]/g, '-').trim();
    const file = `${base}-3d-overview${n}.mp4`;
    if (isNativeApp()) {
      return shareFileNative(file, mp4);
    }
    const url = URL.createObjectURL(mp4);
    const a = document.createElement('a');
    a.href = url;
    a.download = file;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    if (allParts == null) toast.success(tr("3D overview downloaded"));
    return true;
  };

  /** The video of what's chosen: false when it wasn't made or saved. */
  const handleDownload = async (): Promise<boolean> => {
    const canvas = canvasRef.current;
    if (!canvas || !frames.length || recording) return false;
    let saved = false;

    // Frame by frame where the phone has a video encoder.
    const config = await pickEncoder();
    if (config) {
      stopLoop();
      setRecording(true);
      setPlaying(false);
      chaseRef.current = true;
      setConvertProgress(0);
      try {
        const mp4 = await renderVideo(config);
        if (mp4) saved = await saveVideo(mp4);
      } catch (e) {
        console.error('[Flyover] video failed', e);
        toast.error(tr("Failed to render the 3D overview"));
      } finally {
        chaseRef.current = false;
        setConvertProgress(null);
        setRecording(false);
        redraw();
      }
      return saved;
    }

    if (partIndex != null && allParts != null) setAllParts(null); // filmed as it plays: one at a time
    stopLoop();
    setRecording(true);
    setPlaying(true);
    setReverse(false);
    const rateWas = rateRef.current;
    posRef.current = 0;
    dirRef.current = 1;
    rateRef.current = videoSpeed / 100;
    chaseRef.current = true;

    try {
      const stream = canvas.captureStream(FPS);
      let mimeType = 'video/webm;codecs=vp9';
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = 'video/webm;codecs=vp8';
      if (!MediaRecorder.isTypeSupported(mimeType)) mimeType = 'video/webm';

      chunksRef.current = [];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 8_000_000 });
      recorderRef.current = recorder;
      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      const blob = await new Promise<Blob | null>(resolve => {
        recordingResolveRef.current = resolve;
        recorder.onstop = () => {
          const b = new Blob(chunksRef.current, { type: 'video/webm' });
          chunksRef.current = [];
          resolve(b);
        };
        recorder.start(250);
        runLoop(() => {
          // Give the recorder a beat to flush the final frames.
          setTimeout(() => {
            if (recorder.state !== 'inactive') recorder.stop();
          }, 300);
        });
      });

      recorderRef.current = null;
      setPlaying(false);
      if (!blob || blob.size === 0) {
        toast.error(tr("Could not record the flyover"));
        return false;
      }

      setConvertProgress(0);
      toast.info(tr("Converting flyover to MP4..."));
      const mp4 = await convertWebmToMp4(blob, p => setConvertProgress(p));
      saved = await saveVideo(mp4);
    } catch (e) {
      console.error('[Flyover] download failed', e);
      toast.error(tr("Failed to render the 3D overview"));
    } finally {
      chaseRef.current = false;
      rateRef.current = rateWas;
      setConvertProgress(null);
      setRecording(false);
      setPlaying(false);
      redraw();
    }
    return saved;
  };

  // Every part, one after another: each is chosen, its roads waited for and its frames made, then its video.
  const downloadRef = useRef(handleDownload);
  downloadRef.current = handleDownload;
  useEffect(() => {
    if (allParts == null || recording || partIndex !== allParts || settling || !ready || !frames.length) return;
    let live = true;
    // After the first frame of the part has been drawn.
    const t = window.setTimeout(async () => {
      const ok = await downloadRef.current();
      if (!live && !ok) return;
      if (!ok || exportStopRef.current) return setAllParts(null);
      if (allParts + 1 >= parts.length) {
        setAllParts(null);
        toast.success(tr("Every part is saved. Join them in order in your video editor."));
        return;
      }
      setAllParts(allParts + 1);
      setPartIndex(allParts + 1);
    }, 400);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // Not `recording`: it changes while a part's being made, and this would start over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allParts, partIndex, settling, ready, frames]);
  const busy = recording || allParts != null;

  const hasRoute = routeCoords.length >= 2;

  return (
    <div className="fixed inset-0 z-[100] safe-frame-x bg-black flex flex-col overflow-y-auto overscroll-contain" data-no-pull>
      {/* Offscreen map — the visible frame is the composited canvas below. */}
      <div
        ref={mapContainerRef}
        aria-hidden
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          width: CANVAS_W,
          height: CANVAS_H,
          opacity: 0,
          pointerEvents: 'none',
        }}
      />

      {/* Clear of the notch / Dynamic Island, and the side notch in landscape. */}
      <div
        className="flex items-center justify-between pb-3 relative z-10"
        style={{ paddingTop: 'calc(var(--safe-top) + 0.75rem)', paddingLeft: '1rem', paddingRight: '1rem' }}
      >
        <h2 className="text-sm font-semibold">{tr("3D ride overview")}</h2>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label={tr("Close 3D overview")}>
          <X className="w-5 h-5" />
        </Button>
      </div>

      <div className="flex-1 shrink-0 flex items-center justify-center px-3 relative z-10">
        {hasRoute ? (
          <div className="relative w-full short:max-w-[60vh] short:mx-auto">
            <canvas
              ref={canvasRef}
              width={OUT_W}
              height={OUT_H}
              className="w-full rounded-xl border border-border bg-black touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
            />
            <p className="absolute bottom-1 right-2 z-10 text-[9px] text-white/50 pointer-events-none">{tr("Map © OpenStreetMap contributors, OpenFreeMap")}</p>
            {(!ready || settling) && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 text-muted-foreground text-sm">
                <PixelLoader className="w-4 h-4" />{" "}{ready ? null : tr("Loading terrain…")}
              </div>
            )}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center px-6">
            {tr("This ride doesn't have enough GPS data to build a 3D overview.")}
          </p>
        )}
      </div>

      <div className="p-4 safe-bottom space-y-3 relative z-10">
        {/* A long ride, a quarter of an hour at a time. */}
        {parts.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide -mx-1 px-1" data-tip="flyover-parts" role="radiogroup" aria-label={tr("Part of the ride")}>
            {[...parts.map((_, i) => i as number | null), null].map((i) => (
              <button
                key={i ?? 'all'}
                role="radio"
                aria-checked={partIndex === i}
                disabled={busy}
                onClick={() => {
                  stopLoop();
                  setPlaying(false);
                  setPartIndex(i);
                }}
                className={cn(
                  'shrink-0 min-h-11 px-3 rounded-lg text-xs border transition-colors font-mono',
                  partIndex === i ? 'bg-accent/20 border-accent text-accent' : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {i == null
                  ? tr("Whole ride")
                  : `${formatDuration(Math.round((parts[i][0] - parts[0][0]) / 1000))}–${formatDuration(Math.round((parts[i][1] - parts[0][0]) / 1000))}`}
              </button>
            ))}
          </div>
        )}
        {parts.length > 1 && (
          <PageTips
            page="flyover-parts"
            when={ready && !busy}
            tips={[{ target: '[data-tip="flyover-parts"]', text: tr("Long rides come in parts of 15 minutes, so each one plays at a watchable pace. Download one, or all of them to join in your editor.") }]}
          />
        )}
        {/* Where the replay is: drag to any moment. */}
        <input
          type="range"
          min={0}
          max={Math.max(1, frames.length - 1)}
          step={0.01}
          value={pos}
          onChange={(e) => handleScrub(Number(e.target.value))}
          disabled={!ready || !hasRoute || busy || settling}
          aria-label={tr("Replay position")}
          className="w-full accent-[hsl(var(--accent))] h-6"
        />

        <div className="flex items-center justify-center gap-2">
          <Button variant="secondary" size="icon" className="h-12 w-12 rounded-xl" onClick={handleRestart} disabled={!ready || !hasRoute || busy || settling} aria-label={tr("Back to the start")}>
            <SkipBack className="w-5 h-5" />
          </Button>
          <Button variant={playing && reverse ? 'default' : 'secondary'} size="icon" className="h-12 w-12 rounded-xl" onClick={handleRewind} disabled={!ready || !hasRoute || busy || settling} aria-label={tr("Rewind")} aria-pressed={playing && reverse}>
            <Rewind className="w-5 h-5" />
          </Button>
          <Button className="h-12 flex-1 max-w-[9rem] rounded-xl" onClick={handlePlay} disabled={!ready || !hasRoute || busy || settling}>
            {playing && !reverse ? <Pause className="w-5 h-5 mr-2" /> : <Play className="w-5 h-5 mr-2" />}
            {playing && !reverse ? tr("Pause") : tr("Play")}
          </Button>
          <Button variant="secondary" className="h-12 w-14 rounded-xl font-mono text-sm px-0" onClick={handleRate} disabled={recording} aria-label={tr("Playback speed")}>
            {rate}×
          </Button>
          <Button variant={locked ? 'default' : 'secondary'} size="icon" className="h-12 w-12 rounded-xl" onClick={handleLock} disabled={!ready || !hasRoute || busy || settling} aria-pressed={locked} aria-label={locked ? tr("Let go of the rider and look around") : tr("Lock the camera on the rider")}>
            {locked ? <LocateFixed className="w-5 h-5" /> : <Move3d className="w-5 h-5" />}
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground text-center">
          {locked ? tr("Drag to look round the rider, pinch to zoom.") : tr("Drag to move the map, pinch to zoom and turn. Lock on to follow the rider again.")}
        </p>

        {!thermal && (
          <PageTips
            page="flyover-look"
            when={ready && !recording}
            tips={[{ target: '[data-tip="flyover-look"]', text: tr("Pick a look for the flyover: infrared, night vision, CRT or noir. The video you download gets it too.") }]}
          />
        )}
        {/* Sensor looks: on screen and in the video. */}
        {!thermal && (
          <div className="flex items-center justify-center gap-1.5 flex-wrap" data-tip="flyover-look">
            <span className="text-[11px] text-muted-foreground">{tr("Look")}</span>
            {SENSOR_LOOKS.map(v => (
              <button
                key={v}
                disabled={busy}
                onClick={() => setLook(v)}
                aria-pressed={look === v}
                className={cn(
                  'px-2.5 py-1.5 rounded-lg text-xs border transition-colors',
                  look === v
                    ? 'bg-accent/20 border-accent text-accent'
                    : 'border-border text-muted-foreground hover:text-foreground',
                )}
              >
                {LOOK_LABEL[v]()}
              </button>
            ))}
          </div>
        )}

        {convoy && (
          <PageTips
            page="flyover-convoy"
            when={ready && !recording}
            tips={[{ target: '[data-tip="flyover-convoy"]', text: tr("Your convoy is in this one. Turn this off and the camera stays on you.") }]}
          />
        )}
        {(photos.length > 0 || convoy) && (
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {convoy && (
              <button
                type="button"
                data-tip="flyover-convoy"
                disabled={busy}
                aria-pressed={everyone}
                onClick={() => {
                  everyoneRef.current = !everyone;
                  setEveryone(!everyone);
                  if (!rafRef.current) redraw();
                }}
                className={cn('min-h-11 px-3 rounded-lg text-xs border transition-colors inline-flex items-center gap-1.5', everyone ? 'bg-accent/20 border-accent text-accent' : 'border-border text-muted-foreground')}
              >
                <Users className="w-4 h-4" /> {tr("Whole convoy in view")}
              </button>
            )}
            {photos.length > 0 && <button
              type="button"
              disabled={busy}
              aria-pressed={showPhotos}
              onClick={() => setShowPhotos((v) => !v)}
              className={cn('min-h-11 px-3 rounded-lg text-xs border transition-colors inline-flex items-center gap-1.5', showPhotos ? 'bg-accent/20 border-accent text-accent' : 'border-border text-muted-foreground')}
            >
              <ImageIcon className="w-4 h-4" /> {photos.length === 1 ? tr("1 photo") : tr("{0} photos", [photos.length])}
            </button>}
          </div>
        )}

        <div className="flex items-center justify-center gap-2 flex-wrap">
          <span className="text-[11px] text-muted-foreground">{tr("Length")}</span>
          {DURATIONS.map(d => (
            <button
              key={d}
              disabled={busy}
              onClick={() => setDuration(d)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs border transition-colors',
                duration === d
                  ? 'bg-accent/20 border-accent text-accent'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {d}{tr("s")}
            </button>
          ))}
        </div>

        {/* The video is always the chase view, whatever the camera above is doing, at the speed picked here. */}
        <div className="flex items-center justify-center gap-1.5 flex-wrap">
          <span className="text-[11px] text-muted-foreground">{tr("Video speed")}</span>
          {VIDEO_SPEEDS.map(v => (
            <button
              key={v}
              disabled={busy}
              onClick={() => setVideoSpeed(v)}
              aria-pressed={videoSpeed === v}
              className={cn(
                'px-2.5 py-1.5 rounded-lg text-xs border transition-colors font-mono',
                videoSpeed === v
                  ? 'bg-accent/20 border-accent text-accent'
                  : 'border-border text-muted-foreground hover:text-foreground',
              )}
            >
              {v}%
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <Button className="flex-1 min-w-0 h-12 rounded-xl" onClick={() => void handleDownload()} disabled={!ready || !hasRoute || busy || settling || convertProgress !== null}>
            {busy || convertProgress !== null ? <PixelLoader className="w-4 h-4 mr-2" /> : <Download className="w-4 h-4 mr-2" />}
            <span className="truncate">
              {allParts != null
                ? tr("Part {0} of {1}: {2}%", [allParts + 1, parts.length, convertProgress ?? 0])
                : convertProgress !== null
                  ? recording
                    ? tr("Making the video {0}%", [convertProgress])
                    : tr("Converting {0}%", [convertProgress])
                  : recording
                    ? tr("Recording…")
                    : partIndex != null
                      ? tr("Download this part")
                      : tr("Download MP4")}
            </span>
          </Button>
          {/* Without a video encoder each part is filmed as it plays, so only one at a time is offered. */}
          {parts.length > 1 && (allParts != null || typeof VideoEncoder !== 'undefined') && (
            <Button
              variant="secondary"
              className="h-12 rounded-xl shrink-0"
              disabled={!ready || !hasRoute || (recording && allParts == null)}
              onClick={() => {
                if (allParts != null) {
                  exportStopRef.current = true;
                  setAllParts(null);
                  return;
                }
                exportStopRef.current = false;
                setAllParts(0);
                setPartIndex(0);
              }}
            >
              {allParts != null ? tr("Stop") : tr("All {0} parts", [parts.length])}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
