import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CornerUpLeft, CornerUpRight, Route } from 'lucide-react';
import { PixelLoader } from '@/components/PixelLoader';
import { cornerLabel, type Pacenote } from '@/features/map/lib/pacenotes';
import type { Corner } from '@/features/map/lib/pacenoteMaths';
import type { PassengerNotes } from '../hooks/usePassengerPacenotes';
import { metresText } from '@/lib/units';
import { isThermal } from '@/lib/thermal';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** A throw this far (px), or this fast (px/ms), takes the card off the stack. */
const THROW_PX = 80;
const THROW_SPEED = 0.6;
const THROW_MS = 260;
const M_LAT = 111_320;

const still = () => isThermal() || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/**
 * The note's road as it looks on the map, turned so it's ridden from the bottom up: the line in
 * white on a dark casing, where it starts, an arrowhead where it leaves, and each corner's number
 * at its middle.
 */
export function CornerDrawing({ note, className }: { note: Pacenote; className?: string }) {
  const pts = note.shape;
  if (pts.length < 2) return null;
  const lat0 = pts[0][1];
  const mLng = M_LAT * Math.cos((lat0 * Math.PI) / 180);
  const xy = pts.map(([lng, lat]) => [(lng - pts[0][0]) * mLng, (lat - lat0) * M_LAT] as [number, number]);
  // Entry direction: from the start to a point a little in, before the first corner.
  const entryIdx = Math.max(1, Math.min(xy.length - 1, Math.round(((note.along - note.shapeFrom) / Math.max(1, note.shapeTo - note.shapeFrom)) * (xy.length - 1) * 0.8)));
  const [ex, ey] = xy[entryIdx];
  const ang = Math.atan2(ex, ey); // from north, clockwise
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  // Rotate so the entry points up the screen (SVG y runs down).
  const rot = xy.map(([x, y]) => [x * cos - y * sin, -(x * sin + y * cos)] as [number, number]);
  const xs = rot.map((p) => p[0]);
  const ys = rot.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const size = Math.max(maxX - minX, maxY - minY, 40);
  const pad = 14;
  const scale = (100 - pad * 2) / size;
  const ox = pad + (100 - pad * 2 - (maxX - minX) * scale) / 2;
  const oy = pad + (100 - pad * 2 - (maxY - minY) * scale) / 2;
  const P = rot.map(([x, y]) => [ox + (x - minX) * scale, oy + (y - minY) * scale] as [number, number]);
  const d = P.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const at = (m: number) => P[Math.max(0, Math.min(P.length - 1, Math.round(((m - note.shapeFrom) / Math.max(1, note.shapeTo - note.shapeFrom)) * (P.length - 1))))];
  const last = P[P.length - 1];
  const prev = P[Math.max(0, P.length - 3)];
  const a = Math.atan2(last[1] - prev[1], last[0] - prev[0]);
  const head = (r: number, off: number) => `${(last[0] + Math.cos(a + off) * r).toFixed(1)},${(last[1] + Math.sin(a + off) * r).toFixed(1)}`;
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <path d={d} fill="none" stroke="rgb(0 0 0 / 0.55)" strokeWidth={11} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" stroke="white" strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d} fill="none" style={{ stroke: 'hsl(var(--accent))' }} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="0.1 5" />
      <circle cx={P[0][0]} cy={P[0][1]} r={4} fill="white" />
      <polygon points={`${head(0, 0)} ${head(9, Math.PI - 0.5)} ${head(9, Math.PI + 0.5)}`} fill="white" transform={`translate(${(Math.cos(a) * 5).toFixed(1)} ${(Math.sin(a) * 5).toFixed(1)})`} />
      {note.corners.map((c, i) => {
        const [x, y] = at((c.along + c.end) / 2);
        const label = c.roundabout !== undefined ? 'O' : c.keep ? (c.dir === 'left' ? 'KL' : 'KR') : c.sev === 'hairpin' ? 'H' : String(c.sev);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={6.5} style={{ fill: 'hsl(var(--accent))' }} stroke="black" strokeWidth={1} />
            <text x={x} y={y + 2.6} textAnchor="middle" fontSize={label.length > 1 ? 6 : 8} fontWeight={800} fill="black">
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function CornerLine({ c, first }: { c: Corner; first: boolean }) {
  const Icon = c.dir === 'left' ? CornerUpLeft : CornerUpRight;
  return (
    <p className={cn('flex items-center gap-2 font-bold leading-none', first ? 'text-[min(2.6rem,9vw)]' : 'text-[min(1.9rem,7vw)] text-white/85')}>
      <Icon className={cn('shrink-0 text-accent', first ? 'w-9 h-9' : 'w-7 h-7')} strokeWidth={3} />
      <span className="min-w-0 truncate">{cornerLabel(c)}</span>
    </p>
  );
}

function NoteCard({ note, distance }: { note: Pacenote; distance: number | null }) {
  return (
    <div className="h-full w-full rounded-3xl frost-accent border p-4 short:p-3 flex gap-3 overflow-hidden shadow-2xl">
      <div className="min-w-0 flex-1 flex flex-col justify-between">
        <div className="space-y-1.5">
          {note.corners.map((c, i) => (
            <div key={i}>
              {i > 0 && <p className="text-[11px] uppercase tracking-[0.25em] text-muted-foreground pl-1 pb-1">{tr("into")}</p>}
              <CornerLine c={c} first={i === 0} />
            </div>
          ))}
        </div>
        {distance != null && (
          <p className="font-mono text-sm text-muted-foreground mt-2">
            {distance < 30 ? tr("Now") : tr("In {0}", [metresText(distance, 1)])}
          </p>
        )}
      </div>
      <CornerDrawing note={note} className="h-full aspect-square max-w-[48%] shrink-0" />
    </div>
  );
}

/**
 * The passenger's pace notes as a stack of cards, the next corner on top: it's thrown off by
 * itself once the bike is past that corner, and the passenger can throw cards away themselves
 * (either way, like dealing) to look further ahead and call them out; Now brings the stack back.
 */
export function PacenoteDeck({ data, leaderName }: { data: PassengerNotes; leaderName: string | null }) {
  const { notes, current, along, status } = data;
  // The card on top: never behind the bike, may be ahead of it.
  const [shown, setShown] = useState(current);
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null);
  const [throwing, setThrowing] = useState<{ dir: number } | null>(null);
  const start = useRef<{ x: number; y: number; t: number } | null>(null);
  const top = Math.max(shown, current);

  const throwOff = (dir: number) => {
    if (top >= notes.length) return;
    if (still()) {
      setShown(top + 1);
      return;
    }
    setThrowing({ dir });
    window.setTimeout(() => {
      setThrowing(null);
      setDrag(null);
      setShown((s) => Math.max(s, top) + 1);
    }, THROW_MS);
  };

  // The bike passed the top card's corner: it goes by itself.
  const lastCurrent = useRef(current);
  useEffect(() => {
    if (current > lastCurrent.current && shown < current) {
      if (current - shown === 1 && !still()) {
        setThrowing({ dir: -1 });
        const t = window.setTimeout(() => {
          setThrowing(null);
          setShown(current);
        }, THROW_MS);
        lastCurrent.current = current;
        return () => window.clearTimeout(t);
      }
      setShown(current);
    }
    lastCurrent.current = current;
  }, [current, shown]);
  // A new route: start again from the bike.
  useEffect(() => setShown(0), [notes]);

  const down = (e: ReactPointerEvent) => {
    if (throwing) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY, t: performance.now() };
    setDrag({ dx: 0, dy: 0 });
  };
  const move = (e: ReactPointerEvent) => {
    if (!start.current) return;
    setDrag({ dx: e.clientX - start.current.x, dy: (e.clientY - start.current.y) * 0.3 });
  };
  const up = (e: ReactPointerEvent) => {
    const s = start.current;
    start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x;
    const speed = Math.abs(dx) / Math.max(1, performance.now() - s.t);
    if (Math.abs(dx) > THROW_PX || speed > THROW_SPEED) throwOff(Math.sign(dx) || 1);
    else setDrag(null);
  };

  if (status !== 'ready' || !notes.length) {
    return (
      <div className="h-full w-full rounded-3xl frost border border-border/60 flex flex-col items-center justify-center gap-2 p-4 text-center">
        {status === 'waiting' ? <PixelLoader className="w-6 h-6 text-accent" /> : <Route className="w-7 h-7 text-accent" />}
        <p className="text-sm font-semibold">{status === 'waiting' ? tr("Reading the road ahead…") : status === 'ready' ? tr("No corners to call on this route") : tr("No route yet")}</p>
        {status === 'no-route' && (
          <p className="text-xs text-muted-foreground max-w-[18rem]">
            {leaderName ? tr("Pace notes come up once {0} sets where the convoy is going.", [leaderName]) : tr("Pace notes come up once the convoy has somewhere to go.")}
          </p>
        )}
      </div>
    );
  }

  const ahead = top > current;
  const cards = notes.slice(top, top + 3);
  return (
    <div className="relative h-full w-full" data-no-swipe data-no-pull>
      {top >= notes.length ? (
        <div className="h-full w-full rounded-3xl frost border border-border/60 flex items-center justify-center p-4 text-center">
          <p className="text-sm font-semibold">{tr("That's every corner to the end of the route")}</p>
        </div>
      ) : (
        [...cards].reverse().map((note, ri) => {
          const depth = cards.length - 1 - ri;
          const isTop = depth === 0;
          const dx = isTop ? (throwing ? throwing.dir * 700 : drag?.dx ?? 0) : 0;
          const dy = isTop ? (throwing ? -40 : drag?.dy ?? 0) : 0;
          const tilt = isTop ? dx / 18 : 0;
          return (
            <div
              key={`${top + depth}-${note.along}`}
              className={cn('absolute inset-0 touch-none select-none', isTop && 'cursor-grab')}
              style={{
                transform: isTop ? `translate(${dx}px, ${dy}px) rotate(${tilt}deg)` : `translateY(${depth * 10}px) scale(${1 - depth * 0.05})`,
                transition: isTop && drag && !throwing ? 'none' : `transform ${THROW_MS}ms ease-out, opacity ${THROW_MS}ms ease-out`,
                opacity: isTop && throwing ? 0 : depth === 2 ? 0.5 : 1,
                zIndex: 10 - depth,
              }}
              onPointerDown={isTop ? down : undefined}
              onPointerMove={isTop ? move : undefined}
              onPointerUp={isTop ? up : undefined}
              onPointerCancel={isTop ? () => ((start.current = null), setDrag(null)) : undefined}
              role={isTop ? 'group' : undefined}
              aria-label={isTop ? note.text : undefined}
              aria-hidden={!isTop}
            >
              <NoteCard note={note} distance={isTop || depth === 1 ? Math.max(0, note.along - along) : null} />
            </div>
          );
        })
      )}
      {ahead && (
        <button
          type="button"
          onClick={() => setShown(current)}
          className="absolute z-20 -top-3 right-3 h-9 px-3 rounded-xl bg-accent text-accent-foreground text-xs font-semibold shadow-lg glove-hit"
        >
          {tr("Back to now")}
        </button>
      )}
      <p className="absolute z-20 -bottom-5 inset-x-0 text-center text-[10px] font-mono text-muted-foreground" aria-live="polite">
        {tr("{0} of {1}", [Math.min(top + 1, notes.length), notes.length])}
      </p>
    </div>
  );
}
