import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams } from 'react-router-dom';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Check, Clock, Crosshair, Flag, LifeBuoy, Pause, Users } from 'lucide-react';
import { MAP_PIXEL_RATIO } from '@/lib/maplibreWorker';
import { loadDarkMapStyle, OPENFREEMAP_DARK_STYLE_URL } from '@/features/map/lib/darkStyle';
import { whenStyleReady } from '@/features/map/lib/whenStyleReady';
import { supabase } from '@/integrations/supabase/client';
import { PixelLoader } from '@/components/PixelLoader';
import { Button } from '@/components/ui/button';
import { formatDistance, getDistanceLabel } from '@/lib/format';
import { FollowCam, LivePins } from '@/lib/livePins';
import { getMemberColorStyles } from '@/lib/memberColors';
import { regionOfPhone } from '@/lib/riderCountry';
import { RiderPins } from '@/lib/riderPins';
import { isThermal } from '@/lib/thermal';
import { isDemoModeActive } from '@/lib/demoMode';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { CHANGED_EVENT, HERE_EVENT, followTopic } from '@/features/follow/lib/followChannel';
import { cleanUpdate, type FollowStatus, type FollowUpdate } from '@/features/follow/lib/followMaths';

/** No word for this long: say when the last was. */
const QUIET_MS = 45_000;
/** Quiet, or waiting: the server is asked how the ride stands this often. */
const ASK_MS = 60_000;
const TRAIL_MAX = 2000;
const RIDER = 'rider';

interface Standing {
  name: string;
  status: FollowStatus;
  endedAt: number | null;
}

/** Whose ride it is and how it stands. Null: no such link (any more). 'down': couldn't ask. */
async function askServer(id: string): Promise<Standing | null | 'down'> {
  if (id === 'demo' && isDemoModeActive()) return { name: 'Alex', status: 'live', endedAt: null };
  try {
    const { data, error } = await supabase.rpc('follow_public' as never, { _id: id } as never);
    if (error) return 'down';
    if (!data || typeof data !== 'object') return null;
    const d = data as { name?: string; status?: string; endedAt?: string | null };
    const status = (['live', 'help', 'ended', 'arrived'] as const).find((s) => s === d.status) ?? 'live';
    return { name: (d.name ?? '').trim().slice(0, 40), status, endedAt: d.endedAt ? Date.parse(d.endedAt) : null };
  } catch {
    return 'down';
  }
}

const DEMO: FollowUpdate = {
  lat: 53.3405, lng: -1.7769, heading: null, paused: true, color: 'orange', distance: 38.4, to: 'Bakewell', eta: null, riders: 3,
  mates: [
    { i: 1, name: 'Sam', color: 'blue', lat: 53.3411, lng: -1.7785, heading: null },
    { i: 2, name: 'Jo', color: 'green', lat: 53.3397, lng: -1.7752, heading: null },
  ],
};
const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/**
 * blacktoplive.com/follow/<id>: a rider's ride for whoever they sent the link to, with no app or account
 * (features/follow). A live map with the rider, the convoy mates who agreed to be on it, where they're heading and
 * when they'll be there; when they've finished, whether they've said they're safe, or that they've called for
 * help. What it says only ever comes from the rider's phone or the server: no signal is said as no signal.
 */
export default function Follow() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const demo = id === 'demo' && isDemoModeActive();
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const pinsRef = useRef<RiderPins | null>(null);
  const camRef = useRef<FollowCam | null>(null);
  const trail = useRef<[number, number][]>([]);
  const followRef = useRef(true);
  const started = useRef(false);
  const [follow, setFollow] = useState(true);
  const [standing, setStanding] = useState<Standing | null | 'down' | undefined>(undefined);
  const [here, setHere] = useState<(FollowUpdate & { at: number }) | null>(demo ? { ...DEMO, at: Date.now() } : null);
  const [now, setNow] = useState(Date.now());

  const s = standing && standing !== 'down' ? standing : null;
  const name = s?.name || tr("Your rider");
  const over = s?.status === 'ended' || s?.status === 'arrived';
  const quiet = !demo && !!here && now - here.at > QUIET_MS;

  const [livePins] = useState(
    () =>
      new LivePins((_t, dt) => {
        const at = livePins.at(RIDER);
        // North stays up: this is a map to look at, not to steer by.
        return at && followRef.current ? !!camRef.current?.step(at, 0, dt) : false;
      }),
  );

  // How the ride stands: on opening, whenever the rider's phone says it's changed, on coming back, and now and then while there's no word.
  const askRef = useRef<() => void>(() => {});
  useEffect(() => {
    let live = true;
    askRef.current = () =>
      void askServer(id).then((r) => {
        if (!live) return;
        // Couldn't ask: what's known stands.
        setStanding((was) => (r === 'down' && was ? was : r));
      });
    askRef.current();
    const seen = () => !document.hidden && askRef.current();
    document.addEventListener('visibilitychange', seen);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', seen);
    };
  }, [id]);
  const waiting = !here || quiet;
  const settled = standing === null || s?.status === 'arrived';
  useEffect(() => {
    if (demo || settled || (!waiting && !over)) return;
    const t = window.setInterval(() => !document.hidden && askRef.current(), ASK_MS);
    return () => window.clearInterval(t);
  }, [demo, settled, waiting, over]);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(t);
  }, []);

  // The rider's phone: it sends while this page is on the channel.
  // Kept after the ride has finished: "arrived safe" comes after that.
  const listen = !!s && s.status !== 'arrived' && !demo;
  useEffect(() => {
    if (!listen) return;
    const ch = supabase.channel(followTopic(id), { config: { broadcast: { self: false }, presence: { key: crypto.randomUUID() } } });
    ch.on('broadcast', { event: HERE_EVENT }, ({ payload }) => {
      const u = cleanUpdate(payload);
      if (!u) return;
      const last = trail.current[trail.current.length - 1];
      if (!last || last[0] !== u.lng || last[1] !== u.lat) {
        trail.current.push([u.lng, u.lat]);
        if (trail.current.length > TRAIL_MAX) trail.current.shift();
      }
      setNow(Date.now());
      setHere({ ...u, at: Date.now() });
    });
    ch.on('broadcast', { event: CHANGED_EVENT }, () => askRef.current());
    ch.subscribe((status) => {
      if (status === 'SUBSCRIBED') void ch.track({});
    });
    return () => void supabase.removeChannel(ch);
  }, [id, listen]);

  // The map.
  const [mapUp, setMapUp] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    let map: maplibregl.Map | null = null;
    let cancelled = false;
    void loadDarkMapStyle()
      .catch((): string => OPENFREEMAP_DARK_STYLE_URL)
      .then((style) => {
        if (cancelled || !box.current) return;
        map = new maplibregl.Map({ container: box.current, style, center: [0, 25], zoom: 1.5, pixelRatio: MAP_PIXEL_RATIO, attributionControl: false, fadeDuration: isThermal() ? 0 : 300 });
        mapRef.current = map;
        camRef.current = new FollowCam(map);
        map.touchZoomRotate.enable({ around: 'center' });
        map.scrollZoom.enable({ around: 'center' });
        map.on('dragstart', () => {
          followRef.current = false;
          setFollow(false);
        });
        whenStyleReady(map, () => {
          if (!map || map.getSource('follow-trail')) return;
          map.addSource('follow-trail', { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: trail.current } } });
          map.addLayer({ id: 'follow-trail', type: 'line', source: 'follow-trail', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 4, 'line-opacity': 0.55 } });
        });
        setMapUp(true);
      });
    return () => {
      cancelled = true;
      livePins.stop();
      camRef.current?.remove();
      pinsRef.current?.remove();
      pinsRef.current = null;
      map?.remove();
      mapRef.current = null;
    };
  }, [livePins]);

  // Everyone's pins, carried on between updates; the rider's has the ring.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapUp || !here) return;
    const pins = (pinsRef.current ??= new RiderPins(map));
    livePins.moved = pins.nudge;
    const all = [
      { key: RIDER, name, color: here.color, at: here as { lat: number; lng: number; heading: number | null }, followed: true },
      ...here.mates.map((m) => ({ key: `m${m.i}`, name: m.name || tr("Rider"), color: m.color, at: m, followed: false })),
    ];
    for (const key of pins.ids()) {
      if (all.some((p) => p.key === key)) continue;
      livePins.drop(key);
      pins.drop(key);
    }
    for (const p of all) {
      const marker = pins.set(p.key, { name: p.name, color: getMemberColorStyles(p.color || undefined).text, followed: p.followed }, p.at);
      livePins.heard(p.key, marker, { lat: p.at.lat, lng: p.at.lng, heading: p.at.heading, at: here.at });
    }
    (map.getSource('follow-trail') as maplibregl.GeoJSONSource | undefined)?.setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: trail.current } });
    if (!started.current) {
      started.current = true;
      map.jumpTo({ center: [here.lng, here.lat], zoom: 14 });
    }
  }, [here, mapUp, name, livePins]);

  const region = regionOfPhone();
  const unit = !region || ['GB', 'US', 'LR', 'MM'].includes(region) ? 'miles' : 'km';
  const together = here && here.riders > 1 ? here.mates.map((m) => m.name).filter(Boolean).slice(0, 3) : [];
  const more = here ? here.riders - 1 - together.length : 0;
  const line =
    s?.status === 'help'
      ? tr("{0} has called for help", [name])
      : !here
        ? tr("Waiting for {0}", [name])
        : here.paused
          ? tr("{0} has stopped for a break", [name])
          : here.to
            ? tr("{0} is on the way to {1}", [name, here.to])
            : tr("{0} is out riding", [name]);

  return createPortal(
    <div className="fixed inset-0 z-40 bg-background map-shell" data-no-pull>
      <div className="absolute inset-0">
        <div ref={box} className="h-full w-full" />
      </div>
      <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: 'linear-gradient(to bottom, rgb(0 0 0 / 0.65), transparent 24%, transparent 68%, rgb(0 0 0 / 0.75))' }} />

      <p className="absolute top-[calc(1rem+var(--safe-top))] left-[calc(1rem+var(--safe-left))] text-sm font-black tracking-[0.2em] text-white">BLACKTOP</p>

      {standing === undefined ? (
        <div className="absolute inset-0 flex items-center justify-center text-accent">
          <PixelLoader className="w-6 h-6" />
        </div>
      ) : !s || over ? (
        <div className="absolute inset-0 safe-frame flex overflow-y-auto p-4 bg-black/45">
          {s ? (
            <Finished name={name} arrived={s.status === 'arrived'} at={s.endedAt} />
          ) : (
            <div className="m-auto w-full max-w-[340px] rounded-3xl frost-accent bg-card/90 p-6 text-center space-y-2">
              <h1 className="text-xl font-bold">{standing === 'down' ? tr("Couldn't load this page") : tr("This link has ended")}</h1>
              <p className="text-sm text-muted-foreground">
                {standing === 'down' ? tr("Check your connection and try again.") : tr("The rider stopped sharing, or it ran out. Links last for one ride.")}
              </p>
              {standing === 'down' && (
                <Button className="w-full h-12" onClick={() => askRef.current()}>
                  {tr("Try again")}
                </Button>
              )}
            </div>
          )}
        </div>
      ) : (
        <>
          {!follow && here && (
            <button
              type="button"
              onClick={() => {
                followRef.current = true;
                setFollow(true);
                livePins.kick();
              }}
              className="absolute right-[calc(1rem+var(--safe-right))] top-[calc(1rem+var(--safe-top))] h-12 px-4 rounded-2xl frost-accent flex items-center gap-2 text-sm font-semibold touch-target"
            >
              <Crosshair className="w-4 h-4 text-accent" /> {tr("Follow")}
            </button>
          )}
          <section
            aria-live="polite"
            className={cn(
              'absolute bottom-[calc(1.5rem+var(--safe-bottom))] left-[calc(1rem+var(--safe-left))] right-[calc(1rem+var(--safe-right))] sm:right-auto sm:w-[380px] short:right-auto short:w-[340px] rounded-3xl frost-accent bg-card/90 p-4',
              s.status === 'help' && '!border-[hsl(var(--burn))] !border-2',
            )}
          >
            <p className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
              {s.status === 'help' ? (
                <LifeBuoy className="w-3.5 h-3.5 text-[hsl(var(--burn))]" />
              ) : (
                <span className={cn('w-2 h-2 rounded-full', here && !quiet ? 'bg-green-500 animate-pulse' : 'bg-white/40')} />
              )}
              {!here ? tr("No word yet") : quiet ? tr("Last heard at {0}", [clock(here.at)]) : tr("Live")}
            </p>
            <h1 className="mt-1 text-xl font-bold leading-tight text-balance">{line}</h1>
            {s.status === 'help' && <p className="mt-1 text-sm">{tr("Try calling them. If you think they're in danger, call the emergency services: this page can't.")}</p>}
            {s.status !== 'help' && !here && <p className="mt-1 text-sm text-muted-foreground">{tr("They may not have set off yet, or have no signal. The map starts by itself.")}</p>}
            {s.status !== 'help' && quiet && <p className="mt-1 text-sm text-muted-foreground">{tr("No signal, most likely, or their phone is asleep. The map carries on when it's back.")}</p>}
            {here && (
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
                {here.eta && !quiet && !here.paused && s.status !== 'help' && (
                  <span className="flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-accent-2" /> {tr("There about {0}", [clock(here.eta)])}
                  </span>
                )}
                {here.paused && here.to && (
                  <span className="flex items-center gap-1.5">
                    <Pause className="w-4 h-4 text-accent-2" /> {tr("Heading for {0}", [here.to])}
                  </span>
                )}
                <span className="flex items-center gap-1.5">
                  <Flag className="w-4 h-4 text-accent-2" /> {tr("{0} so far", [`${formatDistance(here.distance, unit)} ${getDistanceLabel(unit)}`])}
                </span>
                {here.riders > 1 && (
                  <span className="flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-accent-2" />
                    {together.length === 0 ? here.riders === 2 ? tr("Riding with 1 other") : tr("Riding with {0} others", [here.riders - 1]) : more > 0 ? tr("With {0} and {1} more", [together.join(', '), more]) : tr("With {0}", [together.join(', ')])}
                  </span>
                )}
              </div>
            )}
          </section>
        </>
      )}

      <p className="absolute bottom-[calc(0.3rem+var(--safe-bottom))] left-1/2 -translate-x-1/2 text-[9px] text-white/50 whitespace-nowrap">
        <button type="button" onClick={() => navigate('/')} className="underline">
          {tr("Shared with Blacktop")}
        </button>
        {' · '}
        {tr("Map © OpenStreetMap contributors, OpenFreeMap")}
      </p>
    </div>,
    document.body,
  );
}

/** The ride's over: a slip of paper, stamped once the rider has said they're safe. */
function Finished({ name, arrived, at }: { name: string; arrived: boolean; at: number | null }) {
  return (
    <div className="receipt font-receipt m-auto w-full max-w-[320px] px-6 pt-7 pb-6 text-center border-[3px] border-black/85 shadow-[4px_5px_0_rgba(0,0,0,0.55)]">
      <p className="text-lg tracking-[0.2em]">BLACKTOP</p>
      <h1 className="mt-2 text-[2rem] leading-none font-bold">{arrived ? tr("{0} is back safe", [name]) : tr("{0}'s ride has finished", [name])}</h1>
      {at && <p className="mt-2 text-xl">{tr("Finished at {0}", [clock(at)])}</p>}
      <div className="mt-6 min-h-16 flex items-center justify-center">
        {arrived ? (
          <div className="trip-stamp inline-flex items-center gap-2 px-4 py-2 border-[3px] border-[--ink] rounded-md text-[1.6rem] font-bold tracking-[0.15em] leading-none">
            <Check className="w-6 h-6" strokeWidth={3} /> {tr("ARRIVED SAFE")}
          </div>
        ) : (
          <p className="text-lg leading-snug opacity-80">{tr("They haven't said they're safe yet. This page changes if they do.")}</p>
        )}
      </div>
    </div>
  );
}
