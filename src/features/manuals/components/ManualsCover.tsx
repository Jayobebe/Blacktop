import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * The Manuals shut: an off-white workshop magazine, the Logbook's cousin (same
 * ink outline, hard shadow and size, a title set the same way) with blue and
 * yellow decals, a big spanner across it, an issue badge, an oily thumbprint
 * and a dog-eared corner; back issues stacked behind it.
 */
export function ManualsCover({ label, issue, due, onOpen, className }: { label: string; issue: number; due?: 'over' | 'warn' | null; onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={due ? tr("Open the {0} manual: something in it is due", [label]) : tr("Open the {0} manual", [label])}
      className={cn('group relative mx-auto block w-40 h-56 active:scale-[0.97] transition-transform', className)}
    >
      {/* Back issues, stacked behind. */}
      {[{ r: 5, x: 8 }, { r: -3, x: 4 }].map((b, i) => (
        <div
          key={i}
          className="absolute top-[8%] bottom-[2%] left-[4%] right-[6%] rounded-sm border-2 border-black/80 bg-[#e9e4d6] transition-transform duration-300 group-hover:-translate-y-0.5"
          style={{ transform: `translate(${b.x}px, -${b.x / 2}px) rotate(${b.r}deg)` }}
        >
          <div className="h-5 bg-[#2a56b8] border-b-2 border-black/70" />
        </div>
      ))}

      {/* A sticky flag out of the pages while a job in it is due (yellow) or overdue (red). */}
      {due && (
        <div
          aria-hidden
          className="absolute right-0 top-[44%] z-[2] w-6 h-7 rounded-r-sm border-2 border-black/80 rotate-[4deg] shadow-[2px_2px_0_rgba(0,0,0,0.5)]"
          style={{ background: due === 'over' ? '#e5483b' : '#ffd43b' }}
        />
      )}
      {/* The magazine. */}
      <div className="absolute left-0 top-[10%] bottom-0 right-[3%] rounded-sm border-[3px] border-black/85 bg-[#f4f1ea] shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden">
        {/* masthead band */}
        <div className="absolute inset-x-0 top-0 h-[30%] bg-[#2a56b8] border-b-[3px] border-black/80 flex flex-col items-center justify-center">
          <span className="text-[17px] font-black tracking-[0.2em] text-[#ffd43b] [text-shadow:0_2px_0_rgba(0,0,0,0.6)]">
            {tr("MANUALS")}
          </span>
          <span className="text-[7px] font-bold uppercase tracking-[0.25em] text-white/85">{tr("Workshop")}</span>
        </div>
        {/* yellow decal stripe, corner to corner */}
        <div className="absolute -left-6 top-[52%] w-[150%] h-5 -rotate-[24deg] bg-[#ffd43b] border-y-2 border-black/80">
          <div className="h-full [background-image:repeating-linear-gradient(90deg,transparent_0,transparent_10px,rgba(0,0,0,0.85)_10px,rgba(0,0,0,0.85)_14px)] opacity-25" />
        </div>
        {/* a thin blue pinstripe under it */}
        <div className="absolute -left-6 top-[64%] w-[150%] h-1.5 -rotate-[24deg] bg-[#2a56b8] border-y border-black/70" />
        {/* the spanner */}
        <svg className="absolute left-[14%] top-[34%] w-[74%] h-[52%] drop-shadow-[2px_2px_0_rgba(0,0,0,0.55)]" viewBox="0 0 100 70" aria-hidden>
          <g transform="rotate(-24 50 35)">
            <rect x="22" y="29" width="56" height="12" rx="4" fill="#cfd5dc" stroke="#111" strokeWidth="3" />
            <path d="M16 23 a14 14 0 1 0 0 24 l0 -6 l-7 0 l0 -12 l7 0 z" fill="#cfd5dc" stroke="#111" strokeWidth="3" strokeLinejoin="round" />
            <circle cx="86" cy="35" r="11" fill="#cfd5dc" stroke="#111" strokeWidth="3" />
            <circle cx="86" cy="35" r="5" fill="#f4f1ea" stroke="#111" strokeWidth="2.5" />
            <rect x="28" y="32" width="44" height="2.5" rx="1.2" fill="#fff" opacity="0.8" />
          </g>
        </svg>
        {/* issue badge */}
        <div className="absolute right-2 top-[33%] w-9 h-9 rounded-full border-2 border-black/80 bg-[#ffd43b] flex flex-col items-center justify-center rotate-[10deg] shadow-[2px_2px_0_rgba(0,0,0,0.5)]">
          <span className="text-[6px] font-black uppercase leading-none text-black/80">{tr("No.")}</span>
          <span className="text-[13px] font-black leading-none text-black/90 font-mono">{issue}</span>
        </div>
        {/* the vehicle's name along the foot */}
        <div className="absolute inset-x-0 bottom-0 h-[16%] border-t-2 border-black/70 bg-[#f4f1ea] flex items-center justify-center px-2">
          <span className="max-w-full truncate text-[9px] font-black uppercase tracking-widest text-[#2a56b8]">{label}</span>
        </div>
        {/* an oily thumbprint and a dog-eared corner */}
        <div className="absolute left-3 bottom-[20%] w-6 h-4 rounded-full bg-[radial-gradient(ellipse,rgba(59,42,20,0.28),rgba(59,42,20,0.08)_70%,transparent)] rotate-[30deg]" />
        <div className="absolute right-0 bottom-0 w-5 h-5 bg-[linear-gradient(315deg,hsl(240_6%_4%)_50%,#d8d2c2_50%)]" />
      </div>
    </button>
  );
}
