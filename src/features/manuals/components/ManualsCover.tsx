import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const INK = '#141414';
const BLUE = '#2a56b8';
const YELLOW = '#ffd43b';
const RED = '#e5483b';
const PAPER = '#f4f1ea';

/**
 * A combination spanner drawn the way the covers are drawn: an open jaw set at
 * an angle on one end, a ring with its twelve-point hole on the other, a
 * tapering handle, all one shape under one ink line (the outline is a thick
 * stroke of every part drawn first, the steel filled over it).
 */
function Spanner({ className }: { className?: string }) {
  const parts = (
    <>
      {/* The open end: a round head with a jaw cut into it, turned 15 degrees. */}
      <path transform="rotate(-15 19 22)" d="M7.2 15.5 L17 15.5 L17 28.5 L7.2 28.5 A13.5 13.5 0 1 0 7.2 15.5 Z" />
      {/* The handle, slimmer in the middle. */}
      <path d="M26 16.2 Q60 18.6 94 16.4 L94 27.6 Q60 25.4 26 27.8 Z" />
      {/* The ring end, its hole cut out (even-odd). */}
      <path
        fillRule="evenodd"
        d="M93 22 a12.5 12.5 0 1 0 25 0 a12.5 12.5 0 1 0 -25 0 Z M111.5 22 L109.6 25.3 L105.5 27.6 L101.8 25.3 L99.5 22 L101.8 18.7 L105.5 16.4 L109.6 18.7 Z"
      />
    </>
  );
  return (
    <svg viewBox="0 0 124 44" className={className} aria-hidden>
      <defs>
        <linearGradient id="bt-steel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3f5f7" />
          <stop offset="0.45" stopColor="#c7ced6" />
          <stop offset="1" stopColor="#8c96a1" />
        </linearGradient>
      </defs>
      <g fill={INK} stroke={INK} strokeWidth="6" strokeLinejoin="round">{parts}</g>
      <g fill="url(#bt-steel)">{parts}</g>
      {/* The polished flat down the handle and a glint on each end. */}
      <path d="M32 19.6 Q60 21.4 88 19.6" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity="0.85" />
      <path d="M10 14 A12 12 0 0 1 22 10.5" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity="0.8" />
      <path d="M100 13 A10 10 0 0 1 110 11" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" opacity="0.8" />
    </svg>
  );
}

/**
 * The Manuals shut: an off-white workshop magazine, the Logbook's cousin (same
 * ink outline, hard shadow and size, a title set the same way): a blue
 * masthead, a big red roundel with a yellow and black hazard band across it
 * and a spanner over both, an issue badge, an oily thumbprint and a dog-eared
 * corner; back issues stacked behind, fanning out under a pointer.
 */
export function ManualsCover({ label, issue, due, onOpen, className }: { label: string; issue: number; due?: 'over' | 'warn' | null; onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={due ? tr("Open the {0} manual: something in it is due", [label]) : tr("Open the {0} manual", [label])}
      className={cn('group relative mx-auto block w-40 h-56 active:scale-[0.97] transition-transform', className)}
    >
      {/* Back issues, stacked behind, fanning out under a pointer. */}
      {[
        { r: 6, x: 9, hr: 11 },
        { r: -3, x: 4, hr: -7 },
      ].map((b, i) => (
        <div
          key={i}
          className="absolute top-[8%] bottom-[2%] left-[4%] right-[6%] rounded-sm border-2 border-black/80 bg-[#e9e4d6] overflow-hidden transition-transform duration-500 ease-out [transform:translate(var(--bx),var(--by))_rotate(var(--br))] group-hover:[transform:translate(var(--hx),-6px)_rotate(var(--hr))]"
          style={{ ['--bx' as string]: `${b.x}px`, ['--by' as string]: `-${b.x / 2}px`, ['--br' as string]: `${b.r}deg`, ['--hx' as string]: `${b.x * 1.6}px`, ['--hr' as string]: `${b.hr}deg` }}
        >
          <div className="h-[30%] border-b-2 border-black/70" style={{ background: i ? BLUE : RED }} />
        </div>
      ))}

      {/* A sticky flag out of the pages while a job in it is due (yellow) or overdue (red). */}
      {due && (
        <div
          aria-hidden
          className="absolute -right-1 top-[46%] z-[2] w-6 h-7 rounded-r-sm border-2 border-black/80 rotate-[4deg] shadow-[2px_2px_0_rgba(0,0,0,0.5)] transition-transform duration-300 group-hover:translate-x-1"
          style={{ background: due === 'over' ? RED : YELLOW }}
        />
      )}

      {/* The magazine. */}
      <div className="absolute left-0 top-[10%] bottom-0 right-[3%] rounded-sm border-[3px] border-black/85 shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden" style={{ background: PAPER }}>
        {/* halftone on the paper */}
        <div className="absolute inset-0 opacity-[0.07] [background-image:radial-gradient(#000_1px,transparent_1.2px)] [background-size:4px_4px]" />

        {/* The red roundel, the cover's sun. */}
        <div
          className="absolute left-1/2 top-[57%] w-[112px] h-[112px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-black/85 transition-transform duration-500 group-hover:scale-[1.04]"
          style={{ background: `radial-gradient(circle at 38% 34%, #ff7a68 0%, ${RED} 48%, #b8291e 100%)` }}
        >
          <div className="absolute inset-[9px] rounded-full border-2 border-dashed border-white/45" />
          <div className="absolute inset-0 rounded-full opacity-25 [background-image:radial-gradient(rgba(0,0,0,0.6)_1px,transparent_1.3px)] [background-size:5px_5px]" />
        </div>

        {/* The hazard band, corner to corner across the roundel. */}
        <div className="absolute -left-8 top-[56%] w-[160%] h-6 -rotate-[28deg] border-y-[3px] border-black/85 overflow-hidden" style={{ background: YELLOW }}>
          <div className="h-full [background-image:repeating-linear-gradient(60deg,transparent_0,transparent_9px,rgba(20,20,20,0.92)_9px,rgba(20,20,20,0.92)_15px)]" />
        </div>

        {/* The spanner across them both. */}
        <Spanner className="absolute left-[3%] top-[44%] w-[94%] -rotate-[28deg] drop-shadow-[3px_3px_0_rgba(0,0,0,0.5)] transition-transform duration-500 ease-out group-hover:-rotate-[36deg] group-hover:scale-105" />

        {/* masthead band */}
        <div className="absolute inset-x-0 top-0 h-[27%] border-b-[3px] border-black/85 flex flex-col items-center justify-center" style={{ background: BLUE }}>
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.16),transparent_55%)]" />
          <span className="relative text-[17px] font-black tracking-[0.2em] [text-shadow:0_2px_0_rgba(0,0,0,0.6)]" style={{ color: YELLOW }}>
            {tr("MANUALS")}
          </span>
          <span className="relative mt-0.5 text-[7px] font-bold uppercase tracking-[0.3em] text-white/90">{tr("Workshop")}</span>
        </div>

        {/* issue badge */}
        <div
          className="absolute left-1.5 top-[29%] z-[1] w-9 h-9 rounded-full border-2 border-black/85 flex flex-col items-center justify-center -rotate-[10deg] shadow-[2px_2px_0_rgba(0,0,0,0.5)] transition-transform duration-300 group-hover:-rotate-[22deg]"
          style={{ background: YELLOW }}
        >
          <span className="text-[6px] font-black uppercase leading-none text-black/80">{tr("No.")}</span>
          <span className="text-[13px] font-black leading-none text-black/90 font-mono">{issue}</span>
        </div>

        {/* the vehicle's name along the foot */}
        <div className="absolute inset-x-0 bottom-0 h-[14%] border-t-[3px] border-black/85 flex items-center justify-center px-2" style={{ background: PAPER }}>
          <span className="max-w-full truncate text-[9px] font-black uppercase tracking-widest" style={{ color: BLUE }}>{label}</span>
        </div>
        {/* an oily thumbprint and a dog-eared corner */}
        <div className="absolute left-2.5 bottom-[17%] w-6 h-4 rounded-full bg-[radial-gradient(ellipse,rgba(59,42,20,0.3),rgba(59,42,20,0.08)_70%,transparent)] rotate-[30deg]" />
        <div className="absolute right-0 bottom-0 w-5 h-5 border-l-2 border-t-2 border-black/70 rounded-tl-sm bg-[linear-gradient(315deg,hsl(240_6%_4%)_50%,#d8d2c2_50%)]" />
      </div>
    </button>
  );
}
