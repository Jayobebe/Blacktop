import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { ArrowLeft, IdCard, Navigation, Send } from 'lucide-react';
import { toast } from 'sonner';
import { PixelLoader } from '@/components/PixelLoader';
import { Button } from '@/components/ui/button';
import { CardLift } from '@/features/cards/components/CardLift';
import { whenStyleReady } from '@/features/map/lib/whenStyleReady';
import type { SavedRoute } from '@/features/map/lib/savedRoutes';
import { useShortLandscape } from '@/hooks/useShortLandscape';
import { TIER_LADDER } from '@/features/cards/types';
import { kmText } from '@/lib/units';
import { tr } from '@/lib/i18n';
import { kmAway, roadLine, routeFor, useRoadsHeld, type RoadCard } from '../lib/roadCards';
import { RoadCardFace, RoadFlipCard, roadPicture } from './RoadCard';
import { RoadCardBelow } from './RoadCardBelow';

const SRC = 'bt-road-card';
const accent = () => `hsl(${getComputedStyle(document.documentElement).getPropertyValue('--accent').trim().replace(/\s+/g, ', ')})`;

/**
 * A road card picked on the Blacktop map: the road drawn, the camera over all of it, and its card at the bottom with
 * the way to go and ride it. `onRide` loads it as the route: to its near end, then along the road itself.
 */
export function RoadOnMap({
  map,
  road,
  at,
  riding,
  asking,
  leader,
  onCamera,
  onRide,
  onAsk,
  onBack,
  onLeave,
}: {
  map: MapLibreMap;
  road: RoadCard;
  at: { lat: number; lng: number } | null;
  /** Mid-ride: its card opens, but nothing that would leave the ride. */
  riding: boolean;
  /** In someone else's convoy: its leader is asked to go there instead. */
  asking: boolean;
  leader: string | null;
  /** Just before the camera moves, so the map's own following stands aside. */
  onCamera: () => void;
  onRide: (route: SavedRoute) => void;
  onAsk: () => void;
  onBack: () => void;
  /** Off to another page: the map closes. */
  onLeave: () => void;
}) {
  const held = useRoadsHeld()[road.id];
  const side = useShortLandscape();
  const [busy, setBusy] = useState(false);
  const [lifted, setLifted] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  const camera = useRef(onCamera);
  camera.current = onCamera;

  useEffect(() => {
    const [w, s, e, n] = road.box;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const box = map.getContainer().getBoundingClientRect();
    camera.current();
    map.fitBounds([[w, s], [e, n]], {
      padding: side ? { top: 40, bottom: 40, left: Math.min(380, box.width * 0.5), right: 72 } : { top: Math.min(190, box.height * 0.25), bottom: Math.min(230, box.height * 0.33), left: 40, right: 72 },
      maxZoom: 14,
      pitch: 0,
      bearing: 0,
      duration: reduce ? 0 : 1400,
      essential: true,
    });
    let live = true;
    let stop: (() => void) | undefined;
    roadLine(road.id).then(
      (line) => {
        if (!live) return;
        stop = whenStyleReady(map, () => {
          const data = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } };
          const had = map.getSource(SRC) as GeoJSONSource | undefined;
          if (had) return void had.setData(data);
          map.addSource(SRC, { type: 'geojson', data });
          const layout = { 'line-cap': 'round' as const, 'line-join': 'round' as const };
          map.addLayer({ id: `${SRC}-edge`, type: 'line', source: SRC, layout, paint: { 'line-color': '#000', 'line-opacity': 0.7, 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 5, 14, 11] } });
          map.addLayer({ id: SRC, type: 'line', source: SRC, layout, paint: { 'line-color': accent(), 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 14, 6] } });
        });
      },
      () => live && toast.error(tr("Couldn't open this road. Check your connection.")),
    );
    return () => {
      live = false;
      stop?.();
      if (!map.getStyle()) return;
      for (const id of [SRC, `${SRC}-edge`]) if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(SRC)) map.removeSource(SRC);
    };
    // Turning the phone doesn't move the camera again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, road]);

  const ride = async () => {
    setBusy(true);
    try {
      onRide(await routeFor(road, at));
    } catch {
      toast.error(tr("Couldn't open this road. Check your connection."));
      setBusy(false);
    }
  };
  const share = held?.share ?? 0;
  return (
    <div
      role="region"
      aria-label={road.name}
      className="absolute left-[calc(0.75rem+var(--safe-left))] right-[calc(0.75rem+var(--safe-right))] bottom-[calc(0.75rem+var(--safe-bottom))] short:right-auto short:w-[22rem] mx-auto short:mx-0 max-w-md z-30 rounded-2xl border border-border bg-card/95 shadow-2xl p-3 animate-slide-up"
    >
      <div className="flex gap-3">
        <button type="button" onClick={() => setLifted(true)} aria-label={tr("See the card")} className="shrink-0 rounded-xl overflow-hidden border border-black/50">
          <img ref={picture} src={roadPicture(road.id)} alt="" className="block w-[7.2rem] aspect-[4/3] object-cover [image-rendering:pixelated]" />
        </button>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] text-muted-foreground truncate">{[tr("Road card"), TIER_LADDER.find((t) => t.id === road.tier)?.label].join(' · ')}</p>
          <p className="text-base font-bold leading-tight line-clamp-2">{road.name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{[kmText(road.m / 1000), at ? tr("{0} away", [kmText(kmAway(road, at))]) : null].filter(Boolean).join(' · ')}</p>
          <p className="mt-0.5 text-xs font-semibold text-accent">{held?.at ? tr("Earned") : share ? tr("{0}% ridden", [Math.max(1, Math.floor(share * 100))]) : tr("Ride it to earn it")}</p>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="outline" className="h-12 w-12 rounded-2xl p-0 shrink-0" onClick={onBack} aria-label={tr("Back")}>
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <Button variant="outline" className="h-12 rounded-2xl px-3 flex-1 min-w-0" onClick={() => setLifted(true)}>
          <IdCard className="w-4 h-4 mr-1.5 shrink-0" />
          <span className="truncate">{tr("See the card")}</span>
        </Button>
        {asking ? (
          <Button className="h-12 rounded-2xl px-3 flex-1 min-w-0" onClick={onAsk}>
            <Send className="w-4 h-4 mr-1.5 shrink-0" />
            <span className="truncate">{leader ? tr("Ask {0} to go here", [leader]) : tr("Request")}</span>
          </Button>
        ) : (
          <Button className="h-12 rounded-2xl px-3 flex-1 min-w-0" onClick={() => void ride()} disabled={busy}>
            {busy ? <PixelLoader className="w-4 h-4 mr-1.5" /> : <Navigation className="w-4 h-4 mr-1.5 shrink-0" />}
            <span className="truncate">{tr("Navigate")}</span>
          </Button>
        )}
      </div>
      {lifted && (
        <CardLift
          source={picture.current}
          title={road.name}
          locked={!held?.at}
          front
          render={(turn, onTap) => (held?.at ? <RoadFlipCard road={road} held={held} turn={turn} onTap={onTap} /> : <RoadCardFace road={road} locked share={share} />)}
          below={riding ? undefined : <RoadCardBelow road={road} held={held} onLeave={onLeave} />}
          onClosed={() => setLifted(false)}
        />
      )}
    </div>
  );
}
