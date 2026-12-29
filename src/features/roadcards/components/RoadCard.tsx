import { useEffect, useMemo, useState } from 'react';
import { CornerUpRight, Lock, MountainSnow, Route, Snowflake, TrendingUp } from 'lucide-react';
import { TierFx } from '@/components/TierFx';
import { TIER_LADDER, TIER_STYLES } from '@/features/cards/types';
import { useSettings } from '@/features/settings';
import { tr } from '@/lib/i18n';
import { formatDate, formatDistance, getDistanceLabel } from '@/lib/format';
import { heightText } from '@/lib/units';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { countryName, roadLine, type RoadCard as Road, type RoadHeld } from '../lib/roadCards';
import { marksOf, unpack, type LngLat } from '../lib/roadMaths';

export const roadPicture = (id: string) => `/roads/${id}.png`;

/** The face: the road through its own mountains, drawn from their real heights, on its tier's finish. */
export function RoadCardFace({ road, locked, share }: { road: Road; locked?: boolean; /** Not earned yet: how much of it has been ridden, 0 to 1. */ share?: number }) {
  const { settings } = useSettings();
  const style = TIER_STYLES[road.tier];
  const unit = settings.distanceUnit;
  const facts = [
    { Icon: Route, label: tr("Length"), text: `${formatDistance(road.m / 1609.344, unit)} ${getDistanceLabel(unit)}` },
    { Icon: CornerUpRight, label: tr("Bends"), text: road.bends.toLocaleString() },
    { Icon: MountainSnow, label: tr("Highest point"), text: heightText(road.top, unit) },
    { Icon: TrendingUp, label: tr("Climbing"), text: heightText(road.climb, unit) },
  ];
  return (
    <div className={cn('relative isolate w-full aspect-[5/7] rounded-2xl border-2 overflow-hidden shadow-xl flex flex-col p-2.5 [container-type:inline-size]', style.bg, style.border)}>
      <TierFx tier={road.tier} seed={road.id} still={locked} />
      <div className={cn('relative rounded-xl overflow-hidden border border-black/40 aspect-[4/3] shrink-0 bg-black', locked && 'grayscale-[0.85] brightness-[0.6]')}>
        <img src={roadPicture(road.id)} alt="" draggable={false} className="absolute inset-0 w-full h-full object-cover [image-rendering:pixelated]" />
      </div>
      <span className="absolute top-4 left-4 max-w-[46%] truncate rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold text-white">{countryName(road.country)}</span>
      <span className="absolute top-4 right-4 inline-flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
        {locked && <Lock className="w-2.5 h-2.5" aria-hidden />}
        {TIER_LADDER.find((t) => t.id === road.tier)?.label}
      </span>
      {/* The road itself, with its centre line. */}
      <span className="road-card-tarmac relative block h-[9px] -mx-2.5 mt-2 shrink-0" aria-hidden />
      <div className="relative flex-1 min-h-0 flex items-center">
        <h3 className="w-full text-center font-bold leading-[1.1] text-white line-clamp-2 [text-wrap:balance] [text-shadow:0_1px_3px_rgb(0_0_0/0.85)] text-[clamp(13px,7.4cqw,20px)]">{road.name}</h3>
      </div>
      <div className="relative grid grid-cols-2 gap-1.5 shrink-0">
        {facts.map(({ Icon, label, text }) => (
          <div key={label} className="rounded-lg bg-black/50 border border-white/10 px-2 py-1 min-w-0">
            <p className="flex items-center gap-1 text-[8px] uppercase tracking-wide text-white/70">
              <Icon className="w-2.5 h-2.5 shrink-0" aria-hidden />
              <span className="truncate">{label}</span>
            </p>
            <p className="font-mono text-[13px] font-bold leading-tight text-white whitespace-nowrap">{text}</p>
          </div>
        ))}
      </div>
      {locked && !!share && (
        <span className="absolute inset-x-0 bottom-0 h-1.5 bg-black/60" aria-hidden>
          <span className="block h-full bg-accent" style={{ width: `${Math.round(share * 100)}%` }} />
        </span>
      )}
    </div>
  );
}

/** Its whole line, north up, the part ridden lit. */
export function RoadShape({ road, held, className }: { road: Road; held?: RoadHeld; className?: string }) {
  const [line, setLine] = useState<LngLat[] | null>(null);
  useEffect(() => {
    let live = true;
    roadLine(road.id).then((l) => live && setLine(l), () => {});
    return () => {
      live = false;
    };
  }, [road.id]);
  const drawn = useMemo(() => {
    if (!line) return null;
    const marks = [...marksOf(line), line[line.length - 1]];
    const [w, s, e, n] = road.box;
    const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
    const scale = 88 / Math.max((e - w) * k, n - s, 1e-6);
    const at = ([x, y]: LngLat) => [50 + (x - (w + e) / 2) * k * scale, 50 - (y - (s + n) / 2) * scale] as const;
    const pts = marks.map(at);
    const on = held?.at || !held?.on ? pts.map(() => !!held?.at) : unpack(held.on, pts.length);
    const path = (lit: boolean) => {
      let d = '';
      let down = false;
      pts.forEach(([x, y], i) => {
        if (lit && !on[i]) return (down = false);
        d += `${down ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
        down = true;
      });
      return d;
    };
    return { all: path(false), lit: path(true), a: pts[0], z: pts[pts.length - 1] };
  }, [line, road, held]);
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      {drawn && (
        <>
          <path d={drawn.all} fill="none" stroke="rgb(0 0 0 / 0.55)" strokeWidth="4.6" strokeLinecap="round" strokeLinejoin="round" />
          <path d={drawn.all} fill="none" stroke="rgb(255 255 255 / 0.4)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          {drawn.lit && <path d={drawn.lit} fill="none" style={{ stroke: 'hsl(var(--accent))' }} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
          {[drawn.a, drawn.z].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="2.6" fill="#fff" stroke="#000" strokeWidth="1" />
          ))}
        </>
      )}
    </svg>
  );
}

/** Tap to turn it over: the road's whole shape, and when it was ridden. */
export function RoadFlipCard({ road, held, turn, onTap }: { road: Road; held: RoadHeld; /** Turned from outside (the vault, the reveal). */ turn?: number; onTap?: () => void }) {
  const [own, setOwn] = useState(false);
  const led = turn !== undefined;
  const flipped = led ? Math.round(turn / 180) % 2 === 1 : own;
  const style = TIER_STYLES[road.tier];
  return (
    <button
      type="button"
      data-tip="vault-road"
      onClick={() => {
        if (led) return onTap?.();
        haptics.light();
        setOwn((f) => !f);
      }}
      aria-label={flipped ? tr("Show front of {0}", [road.name]) : tr("Show back of {0}", [road.name])}
      className="block w-full aspect-[5/7] [perspective:1200px] text-left"
    >
      <div
        className={cn('relative w-full h-full transition-transform duration-700 [transform-style:preserve-3d]', !led && flipped && '[transform:rotateY(180deg)]')}
        style={led ? { transform: `rotateY(${turn}deg)`, transitionDuration: '900ms', transitionTimingFunction: 'cubic-bezier(0.3, 0.7, 0.2, 1)' } : undefined}
      >
        <div className="absolute inset-0 [backface-visibility:hidden] [-webkit-backface-visibility:hidden] [transform:rotateY(0deg)_translateZ(1px)]">
          <RoadCardFace road={road} />
        </div>
        <div className={cn('absolute inset-0 rounded-2xl border-2 overflow-hidden shadow-xl flex flex-col items-center p-3.5 gap-2 [backface-visibility:hidden] [-webkit-backface-visibility:hidden] [transform:rotateY(180deg)_translateZ(1px)]', style.bg, style.border)}>
          <span className="absolute inset-0 bg-black/45" aria-hidden />
          <div className="relative w-full min-w-0">
            <p className="text-[10px] uppercase tracking-widest text-white/70 truncate">{countryName(road.country)}</p>
            <h3 className="text-sm font-bold leading-tight text-white line-clamp-2">{road.name}</h3>
          </div>
          <RoadShape road={road} held={held} className="relative flex-1 min-h-0 w-full" />
          <div className="relative w-full rounded-lg bg-black/45 border border-white/10 px-2.5 py-2 text-center text-white">
            <p className="text-xs font-semibold">{held.at ? tr("Earned {0}", [formatDate(new Date(held.at).toISOString())]) : null}</p>
            {held.times > 0 && <p className="text-[11px] text-white/75">{held.times === 1 ? tr("Ridden end to end once") : tr("Ridden end to end {0} times", [held.times])}</p>}
          </div>
        </div>
      </div>
    </button>
  );
}

/** At the size of the full vault's grid. */
export function MiniRoadCard({ road, locked, onClick }: { road: Road; locked?: boolean; onClick: () => void }) {
  const style = TIER_STYLES[road.tier];
  return (
    <button type="button" onClick={onClick} aria-label={road.name} className={cn('relative isolate block w-full rounded-lg border overflow-hidden text-left', style.bg, style.border)}>
      <TierFx tier={road.tier} still />
      <span className={cn('relative block aspect-[5/4] bg-black', locked && 'grayscale-[0.85] brightness-[0.55]')}>
        <img src={roadPicture(road.id)} alt="" loading="lazy" draggable={false} className="absolute inset-0 w-full h-full object-cover [image-rendering:pixelated]" />
      </span>
      {locked && <Lock className="absolute top-1 right-1 w-2.5 h-2.5 text-white/80" aria-hidden />}
      <span className="block px-1 py-0.5 text-[8px] font-semibold leading-tight truncate text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.8)]">{road.name}</span>
    </button>
  );
}

export const WinterNote = () => (
  <p className="flex items-center justify-center gap-1.5 text-xs text-white/70">
    <Snowflake className="w-3.5 h-3.5 shrink-0" aria-hidden />
    {tr("Usually shut in winter. Check it's open before you go.")}
  </p>
);
