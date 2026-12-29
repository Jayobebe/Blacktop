import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CornerUpLeft, CornerUpRight, Route } from 'lucide-react';
import { PixelLoader } from '@/components/PixelLoader';
import { callLead, cornerLabel, type Pacenote } from '@/features/map/lib/pacenotes';
import type { Corner } from '@/features/map/lib/pacenoteMaths';
import type { PassengerNotes } from '../hooks/usePassengerPacenotes';
import { metresText } from '@/lib/units';
import { stillMotion } from '@/lib/livePins';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';

/** A throw this far (px), or this fast (px/ms), takes the card off the stack. */
const THROW_PX = 80;
const THROW_SPEED = 0.6;
const THROW_MS = 320;
const M_LAT = 111_320;

/**
 * The note's road as it looks on the map, turned so it's ridden from the bottom up: the line in
 * white on a dark casing, where it starts, an arrowhead where it leaves, and each corner's number
 * at its middle. With `along` (the bike, metres along the route) a dot rides the road through it.
 */
export function CornerDrawing({ note, along, className }: { note: Pacenote; along?: number | null; className?: string }) {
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
      {along != null && along >= note.shapeFrom && along <= note.shapeTo && (
        <circle r={4.5} fill="white" style={{ stroke: 'hsl(var(--accent))', transform: `translate(${at(along)[0].toFixed(1)}px, ${at(along)[1].toFixed(1)}px)`, transition: 'transform 1s linear' }} strokeWidth={2.5} />
      )}
    </svg>
  );
}

function CornerLine({ c, first }: { c: Corner; first: boolean }) {
  const Icon = c.dir === 'left' ? CornerUpLeft : CornerUpRight;
  return (
    <p className={cn('note-line flex items-center gap-2 font-bold leading-[1.2]', !first && 'note-line-next text-white/85', c.tightens && 'note-line-long')}>
      <Icon className="shrink-0 text-accent w-[1.05em] h-[1.05em]" strokeWidth={3} />
      <span className="min-w-0 line-clamp-2 pb-[0.12em]">{cornerLabel(c)}</span>
    </p>
  );
}

/** One card. Its shape follows the room it has (`.note-card` in index.css): the words beside the drawing, or under it when it's tall. */
function NoteCard({ note, along, speed, top, lead = callLead(speed) }: { note: Pacenote; along: number; speed: number; top: boolean; lead?: number }) {
  const distance = Math.max(0, note.along - along);
  const call = top && distance <= lead;
  return (
    <div className={cn('note-card h-full w-full rounded-3xl frost-accent border overflow-hidden shadow-2xl relative', call && 'note-call')}>
      <div className="note-words min-w-0">
        <div className="note-corners">
          {note.corners.map((c, i) => (
            <div key={i} className="note-corner">
              {i > 0 && <p className="note-into text-[11px] uppercase tracking-[0.25em] text-muted-foreground">{tr("into")}</p>}
              <CornerLine c={c} first={i === 0} />
            </div>
          ))}
        </div>
        {note.known && (
          <p className={cn('text-xs font-semibold', note.known.mood === 'rough' ? 'text-warning' : note.known.mood === 'smooth' ? 'text-emerald-400' : 'text-muted-foreground')}>
            {note.known.mood === 'rough' ? tr("Rough last time") : note.known.mood === 'smooth' ? tr("Smooth every time") : note.known.times === 1 ? tr("Ridden once") : tr("Ridden {0} times", [note.known.times])}
          </p>
        )}
        <p className={cn('font-mono text-sm short:text-xs', call ? 'text-accent font-bold' : 'text-muted-foreground')}>
          {distance < 30 ? tr("Now") : call ? tr("Call it: {0}", [metresText(distance, 1)]) : tr("In {0}", [metresText(distance, 1)])}
        </p>
      </div>
      <CornerDrawing note={note} along={top ? along : null} className="note-road" />
      {/* Fills over the last stretch before the corner, so how soon reads at a glance. */}
      {top && (
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-1.5 bg-white/10">
          <div className="h-full w-full origin-left bg-accent" style={{ transform: `scaleX(${Math.max(0, Math.min(1, 1 - distance / (lead * 2))).toFixed(3)})`, transition: 'transform 1s linear' }} />
        </div>
      )}
    </div>
  );
}

/** The same corner on a new route (a reroute, a route shared again) is the same card. */
const cardKey = (n: Pacenote) => {
  const mid = n.shape[n.shape.length >> 1];
  return `${n.text}@${mid ? `${mid[0].toFixed(4)},${mid[1].toFixed(4)}` : n.along}`;
};

const BEHIND = (depth: number) => `translateY(${depth * 10}px) scale(${1 - depth * 0.05})`;

/**
 * The passenger's pace notes as a stack of cards, the next corner on top: it's thrown off by
 * itself once the bike is past that corner, and the passenger can throw cards away themselves
 * (either way, like dealing) to look further ahead and call them out; Back to now brings the stack
 * back. The card leaving is a copy laid over the stack, so the one under it is already the top card
 * and rises as it goes; a drag moves the cards directly, not through React. Learning a circuit
 * (pages/TrackLearn) deals the same cards: `lead` is its own distance to call at, and `onThrow` moves
 * its lap on to the next card instead of reading ahead.
 */
export function PacenoteDeck({ data, leaderName, lead, onThrow }: { data: PassengerNotes; leaderName: string | null; lead?: number; onThrow?: (next: number) => void }) {
  const { notes, current, along, speed, status } = data;
  // How far the passenger has read ahead; the top card is never behind the bike.
  const [shown, setShown] = useState(0);
  const top = Math.max(shown, current);
  const [leaving, setLeaving] = useState<{ note: Pacenote; from: string; dir: number; id: number } | null>(null);
  const topEl = useRef<HTMLDivElement | null>(null);
  const nextEl = useRef<HTMLDivElement | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const recent = useRef<{ x: number; t: number }[]>([]);
  /** How the passenger let go of the card: where it was and which way. The bike's own passing goes left from where it lies. */
  const thrown = useRef<{ from: string; dir: number } | null>(null);

  // A new route: start again from the bike.
  const lastNotes = useRef(notes);
  const lastTop = useRef(top);
  useLayoutEffect(() => {
    // (The rider's corner memory arriving re-makes the notes, not the route.)
    const sameRoute = lastNotes.current === notes || lastNotes.current[0]?.shape === notes[0]?.shape;
    const was = lastTop.current;
    lastNotes.current = notes;
    lastTop.current = top;
    const how = thrown.current ?? { from: 'none', dir: -1 };
    thrown.current = null;
    start.current = null;
    if (!sameRoute) {
      setShown(0);
      setLeaving(null);
      return;
    }
    if (top === was + 1 && notes[was] && !stillMotion()) setLeaving((l) => ({ note: notes[was], ...how, id: (l?.id ?? 0) + 1 }));
  }, [top, notes]);

  const fly = (el: HTMLDivElement | null) => {
    if (!el || !leaving || el.dataset.gone) return;
    el.dataset.gone = '1';
    const id = leaving.id;
    const out = `translate(${leaving.dir * 120}%, -6%) rotate(${leaving.dir * 14}deg)`;
    const a = el.animate([{ transform: leaving.from === 'none' ? 'translate(0,0)' : leaving.from, opacity: 1 }, { transform: out, opacity: 0 }], { duration: THROW_MS, easing: 'cubic-bezier(0.3, 0.1, 0.6, 1)', fill: 'forwards' });
    a.onfinish = () => setLeaving((l) => (l?.id === id ? null : l));
  };

  const down = (e: ReactPointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    start.current = { x: e.clientX, y: e.clientY };
    recent.current = [{ x: e.clientX, t: performance.now() }];
  };
  const dragged = (e: ReactPointerEvent) => {
    const dx = e.clientX - start.current!.x;
    return { dx, css: `translate(${dx}px, ${(e.clientY - start.current!.y) * 0.3}px) rotate(${dx / 18}deg)` };
  };
  const move = (e: ReactPointerEvent) => {
    if (!start.current || !topEl.current) return;
    const { dx, css } = dragged(e);
    topEl.current.style.transition = 'none';
    topEl.current.style.transform = css;
    // The next card comes up to meet it.
    if (nextEl.current) {
      nextEl.current.style.transition = 'none';
      nextEl.current.style.transform = BEHIND(1 - Math.min(1, Math.abs(dx) / (THROW_PX * 2)));
    }
    const now = performance.now();
    recent.current = [...recent.current.filter((p) => now - p.t < 90), { x: e.clientX, t: now }];
  };
  const settle = () => {
    start.current = null;
    for (const [el, depth] of [[topEl.current, 0], [nextEl.current, 1]] as const) {
      if (!el) continue;
      el.style.transition = '';
      el.style.transform = BEHIND(depth);
    }
  };
  const up = (e: ReactPointerEvent) => {
    if (!start.current) return;
    const { dx, css } = dragged(e);
    const first = recent.current[0];
    const flick = first ? (e.clientX - first.x) / Math.max(16, performance.now() - first.t) : 0;
    const go = Math.abs(dx) > THROW_PX || (Math.abs(flick) > THROW_SPEED && Math.abs(dx) > 12);
    settle();
    if (!go) return;
    thrown.current = { from: css, dir: Math.sign(dx) || 1 };
    if (onThrow) onThrow(top + 1);
    else setShown(top + 1);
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
    <div className="note-box relative h-full w-full" data-no-swipe data-no-pull>
      {top >= notes.length ? (
        <div className="h-full w-full rounded-3xl frost border border-border/60 flex items-center justify-center p-4 text-center">
          <p className="text-sm font-semibold">{tr("That's every corner to the end of the route")}</p>
        </div>
      ) : (
        [...cards].reverse().map((note, ri) => {
          const depth = cards.length - 1 - ri;
          const isTop = depth === 0;
          return (
            <div
              key={cardKey(note)}
              ref={isTop ? topEl : depth === 1 ? nextEl : undefined}
              className={cn('note-slot absolute inset-0 touch-none select-none', isTop && 'cursor-grab')}
              style={{ transform: BEHIND(depth), opacity: depth === 2 ? 0.5 : 1, zIndex: 10 - depth }}
              onPointerDown={isTop ? down : undefined}
              onPointerMove={isTop ? move : undefined}
              onPointerUp={isTop ? up : undefined}
              onPointerCancel={isTop ? settle : undefined}
              role={isTop ? 'group' : undefined}
              aria-label={isTop ? note.text : undefined}
              aria-hidden={!isTop}
            >
              <NoteCard note={note} along={along} speed={speed} top={isTop} lead={lead} />
            </div>
          );
        })
      )}
      {leaving && (
        <div key={leaving.id} ref={fly} aria-hidden className="pointer-events-none absolute inset-0 z-[15]">
          <NoteCard note={leaving.note} along={along} speed={speed} top={false} />
        </div>
      )}
      {ahead && (
        <button
          type="button"
          onClick={() => setShown(current)}
          className="absolute z-20 top-2 right-2 h-9 px-3 rounded-xl bg-accent text-accent-foreground text-xs font-semibold shadow-lg glove-hit"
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
