import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, RotateCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { isThermal } from '@/lib/thermal';
import { useOnScreen } from '@/hooks/useOnScreen';

const still = () => isThermal() || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** Back-out easing with a 4 % overshoot (art bible: instruments). */
const overshoot = (t: number) => {
  const s = 0.9;
  const x = t - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};

/**
 * 0 → 1 the first time the element is on screen, over 900 ms with a small
 * overshoot; then it stays. At once under Thermal mode and reduced motion.
 */
export function useArrival(ref: React.RefObject<Element>): number {
  const seen = useOnScreen(ref);
  const [t, setT] = useState(() => (still() ? 1 : 0));
  const started = useRef(false);
  // Keyed on `seen` alone: keyed on `t` too, every frame's update cancelled the
  // next frame and the instruments stopped after their first one.
  useEffect(() => {
    if (!seen || started.current) return;
    if (still()) {
      setT(1);
      return;
    }
    started.current = true;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 900);
      setT(p >= 1 ? 1 : overshoot(p));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      // Unmounted (or Strict Mode's rehearsal) mid-roll: let it start again.
      started.current = false;
    };
  }, [seen]);
  return t;
}

/** Holds `t` for one instrument: its arrival starts when it's first on screen. */
export function Arrive({ children, className }: { children: (t: number) => ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const t = useArrival(ref);
  return (
    <span ref={ref} className={cn('block w-full', className)}>
      {children(t)}
    </span>
  );
}

interface Props {
  label: string;
  /** One fact, on the back. */
  fact: ReactNode;
  /** Where the figure came from, and what the button says. */
  to?: string;
  toLabel?: string;
  wide?: boolean;
  /** Stretched across a row it wasn't drawn for: the fact goes beside the object, not empty space. */
  beside?: boolean;
  tip?: string;
  className?: string;
  children: ReactNode;
}

/**
 * One Stats instrument (art bible: label, instrument, a turn-over fact in the
 * accent, a tap through). Tapping turns it over; the back has the fact and the
 * way to where the figure came from.
 */
export function InstrumentCard({ label, fact, to, toLabel, wide, beside, tip, className, children }: Props) {
  const [turned, setTurned] = useState(false);
  const navigate = useNavigate();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={turned}
      aria-label={label}
      data-tip={tip}
      onClick={() => setTurned((v) => !v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          setTurned((v) => !v);
        }
      }}
      className={cn('group badge-flip text-left cursor-pointer animate-slide-up', wide && 'col-span-2', className)}
    >
      <span className={cn('badge-flip-inner', turned && 'is-flipped')}>
        <span className="badge-face no-frost rounded-2xl border border-border/60 bg-card/60 p-3 flex flex-col gap-1.5">
          <span className="flex items-center gap-2">
            <span className="flex-1 min-w-0 text-[11px] uppercase tracking-[0.18em] text-muted-foreground font-semibold">{label}</span>
            <RotateCw className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0" aria-hidden />
          </span>
          {beside && wide ? (
            <span className="flex-1 flex items-center gap-3 min-w-0">
              <span className="w-1/2 shrink-0 pb-1 pr-1 transition-transform duration-500 ease-out group-hover:-translate-y-0.5 group-hover:-rotate-[0.6deg]">{children}</span>
              <span className="flex-1 min-w-0 text-[13px] leading-snug text-muted-foreground">{fact}</span>
            </span>
          ) : (
            <span className="flex-1 flex flex-col justify-center min-w-0 pb-1 pr-1 transition-transform duration-500 ease-out group-hover:-translate-y-0.5 group-hover:-rotate-[0.6deg]">{children}</span>
          )}
        </span>
        <span className="badge-face badge-back no-frost rounded-2xl border border-border/60 bg-card/60 p-2 flex" aria-hidden={!turned}>
          {/* An index card: ruled lines, a red margin, the fact written on it. */}
          <span className="relative flex-1 flex flex-col gap-2 rounded-md border-[3px] border-black/85 bg-[#f4f1ea] p-2.5 pl-5 shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden text-[#141414]">
            <span aria-hidden className="absolute inset-0 top-[3.35rem] [background-image:repeating-linear-gradient(180deg,transparent_0,transparent_19px,rgba(42,86,184,0.22)_19px,rgba(42,86,184,0.22)_20px)]" />
            <span aria-hidden className="absolute inset-x-0 top-[3.25rem] h-[1.5px] bg-[#e5483b]/60" />
            <span aria-hidden className="absolute left-3 inset-y-0 w-px bg-[#e5483b]/40" />
            <span className="relative flex items-start gap-2">
              <span className="flex-1 min-w-0 pt-1 text-[10px] uppercase tracking-[0.2em] font-black text-black/55">{label}</span>
              {to && (
                <button
                  type="button"
                  tabIndex={turned ? 0 : -1}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(to);
                  }}
                  className="shrink-0 min-h-11 max-w-[60%] px-2.5 rounded-xl border-[2.5px] border-black/85 bg-accent text-accent-foreground text-[12px] leading-tight font-black inline-flex items-center gap-1 shadow-[2px_3px_0_rgba(0,0,0,0.55)] active:translate-y-px"
                >
                  {toLabel ?? tr("Open")} <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}
            </span>
            <span className="relative flex-1 font-typewriter text-[14px] leading-[20px] font-bold">{fact}</span>
          </span>
        </span>
      </span>
    </div>
  );
}
