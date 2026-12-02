/**
 * The Manuals' paper (art bible §5): an off-white workshop magazine with blue
 * and yellow decals (the owner's call, 2026-12-02), inked, worn where a seed
 * says (oil thumbprints, a ring, a dog-eared corner, a torn edge), never over
 * text, and plain under Thermal mode. Paperclips only grip an edge; stamps
 * press on once and stay.
 */
import { Wrench } from 'lucide-react';
import { cn } from '@/lib/utils';
import { isThermal } from '@/lib/thermal';
import { tr } from '@/lib/i18n';
import type { Spanners } from '../lib/jobs';

export const PAPER = '#f4f1ea';
/** The magazine's decals: the masthead blue and the stripe yellow. */
export const DECAL_BLUE = '#2a56b8';
export const DECAL_YELLOW = '#ffd43b';
export const INK = '#2a2117';
export const RED = '#b3261e';
export const BLUE = '#1d3a8a';
export const HIGHLIGHT = '#f7e27a';

/** A small, steady number from a string: the same page always wears the same way. */
function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Wear kept to the margins (at most a corner and an edge), so it never sits over text. */
function Wear({ seed }: { seed: string }) {
  const r = seeded(seed);
  const corner = r() < 0.5 ? 'right' : 'left';
  const thumb = { x: corner === 'right' ? 6 + r() * 10 : 84 - r() * 10, y: 70 + r() * 20, rot: r() * 360 };
  const ring = r() < 0.55;
  const ringAt = { x: corner === 'right' ? 88 + r() * 6 : 4 + r() * 6, y: 4 + r() * 10 };
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <defs>
        <radialGradient id={`oil-${seed}`}>
          <stop offset="0" stopColor="#3b2a14" stopOpacity="0.22" />
          <stop offset="0.7" stopColor="#3b2a14" stopOpacity="0.1" />
          <stop offset="1" stopColor="#3b2a14" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* An oily thumbprint near a bottom corner. */}
      <ellipse cx={thumb.x} cy={thumb.y} rx="5" ry="3.2" fill={`url(#oil-${seed})`} transform={`rotate(${thumb.rot} ${thumb.x} ${thumb.y})`} />
      {ring && <ellipse cx={ringAt.x} cy={ringAt.y} rx="5" ry="3" fill="none" stroke="#5a3f1c" strokeOpacity="0.16" strokeWidth="0.5" />}
    </svg>
  );
}

/** One sheet of the manual. `torn` frays its top edge; `dog` folds a corner. */
export function Sheet({ seed, children, className, torn, dog = true }: { seed: string; children: React.ReactNode; className?: string; torn?: boolean; dog?: boolean }) {
  const plain = isThermal();
  return (
    <div
      className={cn('relative isolate rounded-sm border-[3px] border-black/85 px-4 pb-5 pt-4 shadow-[4px_5px_0_rgba(0,0,0,0.55)]', className)}
      style={{
        background: PAPER,
        color: INK,
        clipPath: torn && !plain ? 'polygon(0 6px, 4% 2px, 9% 5px, 15% 1px, 22% 4px, 30% 0, 38% 4px, 47% 1px, 55% 5px, 63% 2px, 71% 5px, 79% 1px, 87% 4px, 94% 1px, 100% 5px, 100% 100%, 0 100%)' : undefined,
      }}
    >
      {!plain && <Wear seed={seed} />}
      {dog && !plain && (
        <span
          aria-hidden
          className="pointer-events-none absolute right-0 top-0 h-5 w-5"
          style={{ background: 'linear-gradient(225deg, hsl(240 6% 4%) 50%, #d8d2c2 50%)' }}
        />
      )}
      <div className="relative">{children}</div>
    </div>
  );
}

/** A magazine section heading: heavy capitals on the blue decal, a yellow rule under it. */
export function Heading({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn('mb-3', className)}>
      <p className="inline-block -ml-1 rounded-sm border-2 border-black/80 px-2 py-0.5 text-[13px] font-black uppercase tracking-[0.16em] text-white" style={{ background: DECAL_BLUE }}>
        {children}
      </p>
      <div className="mt-1.5 h-1.5 w-full border-y border-black/70" style={{ background: DECAL_YELLOW }} />
    </div>
  );
}

/** Typed text (job records): the typewriter face. */
export function Typed({ children, className }: { children: React.ReactNode; className?: string }) {
  return <p className={cn('font-typewriter', className)}>{children}</p>;
}

/** A paperclip gripping the top edge of whatever it sits on (place it at that edge). */
export function Paperclip({ className }: { className?: string }) {
  return (
    <svg className={cn('pointer-events-none absolute h-9 w-4', className)} viewBox="0 0 16 36" aria-hidden>
      <path d="M5 30 V7 a3 3 0 0 1 6 0 V26 a5 5 0 0 1 -10 0 V9" fill="none" stroke="#8d939b" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M11 7 V26" fill="none" stroke="#c9ced4" strokeWidth="0.8" strokeLinecap="round" />
    </svg>
  );
}

/** A rider's photo on paper: 3 px white border, a slight turn, a soft contact shadow. */
export function PaperPhoto({ src, tilt = -3, className, alt = '' }: { src: string; tilt?: number; className?: string; alt?: string }) {
  return (
    <div className={cn('relative bg-white p-[3px] shadow-[0_2px_4px_rgba(0,0,0,0.35)]', className)} style={{ transform: `rotate(${tilt}deg)` }}>
      <img src={src} alt={alt} className="block h-full w-full object-cover [image-rendering:pixelated]" draggable={false} />
    </div>
  );
}

/** The spanner key: 1 easy, 2 needs tools, 3 takes time. */
export function SpannerKey({ n, className }: { n: Spanners; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-0.5', className)} aria-label={tr("{0} of 3 spanners", [n])}>
      {[1, 2, 3].map((i) => (
        <Wrench key={i} className="h-3.5 w-3.5" style={{ color: INK, opacity: i <= n ? 0.9 : 0.2 }} />
      ))}
    </span>
  );
}

/** A rubber stamp: capitals in a box, tilted, pressed on once. */
export function Stamp({ text, color = RED, tilt = -6, animate, className }: { text: string; color?: string; tilt?: number; animate?: boolean; className?: string }) {
  return (
    <span
      className={cn('inline-block rounded-sm border-[3px] px-2 py-0.5 font-black uppercase tracking-[0.15em] mix-blend-multiply', animate && 'paper-stamp-in', className)}
      style={{ color, borderColor: color, transform: `rotate(${tilt}deg)`, ['--stamp-tilt' as string]: `${tilt}deg`, opacity: 0.88 }}
    >
      {text}
    </span>
  );
}

/** A figure the rider must notice inside a step: their own value, highlighted. */
export function Highlight({ children }: { children: React.ReactNode }) {
  return <mark className="rounded-[2px] px-1 font-semibold" style={{ background: HIGHLIGHT, color: INK }}>{children}</mark>;
}
