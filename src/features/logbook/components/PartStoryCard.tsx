import { useId } from 'react';
import type { PartKind } from '@/features/garage/lib/ledger';
import { partName, type Part } from '@/features/garage/lib/ledger';
import { isTyre, type PartStory } from '@/features/garage/lib/partStory';
import { PixelLoader } from '@/components/PixelLoader';
import { tr } from '@/lib/i18n';
import { fmtDate } from './BookPage';

const INK = '#1c1712';
const pct = (left: number, right: number) => Math.round((left / Math.max(1, left + right)) * 100);

/**
 * The part itself, drawn as the Garage's books are (thick ink, a hard shadow), as worn as its distance says: a
 * tyre's grooves fill in and, on something that leans, each shoulder is scrubbed by its share of the corners; a
 * pad's lining thins; a chain's links stretch apart; a battery runs down.
 */
export function PartDrawing({ kind, wear, left, right, leans, className }: { kind: PartKind; wear: number; left: number; right: number; leans: boolean; className?: string }) {
  const id = useId();
  const w = Math.max(0, Math.min(1, wear));
  const line = { stroke: INK, strokeWidth: 4, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };
  const share = left + right > 0 ? pct(left, right) / 100 : 0.5;
  if (isTyre(kind)) {
    const wide = kind === 'tyre_rear' ? 0 : 9;
    const [a, b] = [18 + wide, 102 - wide];
    const groove = { stroke: '#0c0c0d', strokeWidth: 5.5 - w * 4, strokeOpacity: 1 - w * 0.65, fill: 'none', strokeLinecap: 'round' as const };
    return (
      <svg viewBox="0 0 120 130" className={className} aria-hidden>
        <defs>
          <clipPath id={`${id}c`}>
            <rect x={a} y={6} width={b - a} height={114} rx={30} />
          </clipPath>
          <linearGradient id={`${id}l`} x1="0" x2="1">
            <stop offset="0" stopColor="#b9b2a4" stopOpacity={0.95} />
            <stop offset="1" stopColor="#b9b2a4" stopOpacity={0} />
          </linearGradient>
          <linearGradient id={`${id}r`} x1="1" x2="0">
            <stop offset="0" stopColor="#b9b2a4" stopOpacity={0.95} />
            <stop offset="1" stopColor="#b9b2a4" stopOpacity={0} />
          </linearGradient>
        </defs>
        <rect x={a + 5} y={11} width={b - a} height={114} rx={30} fill="rgba(0,0,0,0.35)" />
        <rect x={a} y={6} width={b - a} height={114} rx={30} fill="#3b3b3f" />
        <g clipPath={`url(#${id}c)`}>
          {[-14, 12, 38, 64, 90, 116].map((y) => (
            <g key={y}>
              <path d={`M56 ${y + 22} Q44 ${y + 14} ${a + 8} ${y + 2}`} {...groove} />
              <path d={`M64 ${y + 34} Q76 ${y + 26} ${b - 8} ${y + 14}`} {...groove} />
            </g>
          ))}
          <path d="M60 0V130" {...groove} />
          {leans && left + right > 0 && (
            <>
              <rect x={a} y={0} width={10 + share * 34} height={130} fill={`url(#${id}l)`} />
              <rect x={b - 10 - (1 - share) * 34} y={0} width={10 + (1 - share) * 34} height={130} fill={`url(#${id}r)`} />
            </>
          )}
        </g>
        <rect x={a} y={6} width={b - a} height={114} rx={30} fill="none" {...line} />
      </svg>
    );
  }
  if (kind === 'pads') {
    const thick = 34 - w * 26;
    return (
      <svg viewBox="0 0 120 130" className={className} aria-hidden>
        <rect x={56} y={14} width={8} height={104} fill="#c3cad2" {...line} strokeWidth={3} />
        {[0, 1].map((s) => (
          <g key={s} transform={s ? 'matrix(-1 0 0 1 120 0)' : undefined}>
            <rect x={54 - thick} y={34} width={thick} height={62} rx={3} fill="#8a5a3a" {...line} />
            <rect x={44 - thick} y={26} width={10} height={78} rx={3} fill="#9aa4ae" {...line} />
          </g>
        ))}
      </svg>
    );
  }
  if (kind === 'chain') {
    const gap = 27 + w * 3;
    return (
      <svg viewBox="0 0 120 130" className={className} aria-hidden>
        <g transform="rotate(-28 60 65)">
          {[-1, 0, 1, 2].map((i) => (
            <g key={i} transform={`translate(${i * gap + 32} 65)`}>
              <rect x={-14} y={-11} width={gap + 14} height={22} rx={11} fill={i % 2 ? '#c3cad2' : '#8c96a1'} {...line} />
              <circle r={4.5} fill="#e9e6dc" stroke={INK} strokeWidth={3} />
            </g>
          ))}
        </g>
      </svg>
    );
  }
  if (kind === 'battery')
    return (
      <svg viewBox="0 0 120 130" className={className} aria-hidden>
        <rect x={19} y={43} width={92} height={72} rx={6} fill="rgba(0,0,0,0.35)" />
        <rect x={28} y={28} width={16} height={12} fill="#e5483b" {...line} />
        <rect x={76} y={28} width={16} height={12} fill="#9aa4ae" {...line} />
        <rect x={14} y={38} width={92} height={72} rx={6} fill="#2f3237" {...line} />
        <rect x={24} y={62} width={72} height={26} rx={3} fill="#ffd43b" {...line} strokeWidth={3} />
        <path d="M34 75h12M40 69v12M74 75h12" {...line} strokeWidth={3.5} />
      </svg>
    );
  return (
    <svg viewBox="0 0 120 130" className={className} aria-hidden>
      <path d="M22 46 60 28l38 18v44L60 108 22 90Z" fill="#c69a63" {...line} />
      <path d="M22 46 60 64l38-18M60 64v44" fill="none" {...line} />
      <path d="M41 37l38 18v14" fill="none" stroke="#e9d9b0" strokeWidth={7} />
    </svg>
  );
}

function Fact({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="border-b border-dashed border-[#1c1712]/25 py-1.5 last:border-0">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-semibold">{label}</span>
        <span className="font-typewriter text-[14px] font-bold text-right">{value}</span>
      </div>
      {sub && <p className="text-[11.5px] leading-snug text-[#1c1712]/70">{sub}</p>}
    </div>
  );
}

/** A part's story on a workshop tag: what it is, what it's been through, and where it's heading. */
export function PartStoryCard({ part, story, counting, leans, dist }: { part: Part; story: PartStory; counting: boolean; leans: boolean; dist: (km: number) => string }) {
  const old = !!part.replacedAt;
  const wear = part.lifeKm ? story.km / part.lifeKm : old ? 0.9 : 0;
  const corners = story.left + story.right;
  const l = pct(story.left, story.right);
  const name = part.name && part.name !== partName(part.kind) ? part.name : null;
  return (
    <div className="relative rounded-xl border-[3px] border-black/85 bg-[#ecdcb4] px-4 pt-7 pb-3 text-[#1c1712] shadow-[4px_5px_0_rgba(0,0,0,0.55)]">
      {/* The tag's eyelet. */}
      <span aria-hidden className="absolute left-1/2 top-2 -translate-x-1/2 w-4 h-4 rounded-full border-[3px] border-[#b0603a] bg-[#0b0b0c]" />
      <div className="flex items-center gap-3">
        <PartDrawing kind={part.kind} wear={wear} left={story.left} right={story.right} leans={leans} className="w-[92px] h-[100px] shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-black uppercase tracking-[0.16em] text-[#8a3b12]">{partName(part.kind)}</p>
          {name && <p className="text-[17px] font-black leading-tight line-clamp-2">{name}</p>}
          <p className="mt-0.5 text-[12px] text-[#1c1712]/75">
            {old ? tr("Fitted {0}, replaced {1}", [fmtDate(part.fittedAt), fmtDate(part.replacedAt!)]) : tr("Fitted {0}", [fmtDate(part.fittedAt)])}
          </p>
          <p className="mt-1 font-typewriter text-[24px] font-bold leading-none">{dist(story.km)}</p>
        </div>
      </div>
      <div className="mt-2">
        {part.lifeKm && !old ? (
          <div className="pb-1.5">
            <div className="h-2.5 rounded-sm border-2 border-black/80 bg-[#fbf4df] overflow-hidden">
              <div className="h-full" style={{ width: `${Math.min(100, wear * 100)}%`, background: wear >= 0.9 ? '#a3261b' : wear >= 0.7 ? '#c98618' : '#2f6b2f' }} />
            </div>
            <p className="mt-1 text-[11.5px] text-[#1c1712]/75">
              {wear >= 1 ? tr("Past the {0} you expected of it", [dist(part.lifeKm)]) : tr("{0} left of the {1} you expect of it", [dist(part.lifeKm - story.km), dist(part.lifeKm)])}
            </p>
          </div>
        ) : null}
        <Fact label={tr("Rides")} value={story.rides.toLocaleString()} />
        {(corners > 0 || counting) && (
          <div className="border-b border-dashed border-[#1c1712]/25 py-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-[13px] font-semibold">{tr("Corners")}</span>
              <span className="font-typewriter text-[14px] font-bold">{counting ? <PixelLoader className="w-3.5 h-3.5 inline-block" /> : corners.toLocaleString()}</span>
            </div>
            {!counting && (
              <>
                <div className="mt-1 flex h-2 gap-[2px]" aria-hidden>
                  <span className="rounded-l-sm bg-[#1c1712]" style={{ width: `${l}%` }} />
                  <span className="flex-1 rounded-r-sm bg-[#b0603a]" />
                </div>
                <p className="mt-0.5 flex justify-between text-[11.5px] text-[#1c1712]/75">
                  <span>{tr("Left {0}", [`${l}%`])}</span>
                  <span>{tr("Right {0}", [`${100 - l}%`])}</span>
                </p>
              </>
            )}
            {!counting && story.uncounted > 0 && <p className="text-[11.5px] text-[#1c1712]/70">{tr("Older rides not counted, their tracks had already gone: {0}", [story.uncounted])}</p>}
          </div>
        )}
        {story.trackDays > 0 && <Fact label={tr("Track days")} value={story.trackDays} sub={[story.laps === 1 ? tr("1 lap") : tr("{0} laps", [story.laps]), story.circuits.slice(0, 3).join(', ')].filter(Boolean).join(' · ')} />}
        {story.last && !old && <Fact label={tr("The last one")} value={dist(story.last.km)} sub={story.last.name} />}
        {story.wornBy && <Fact label={tr("At your pace")} value={new Date(story.wornBy).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} sub={tr("When it'll have done what you expect of it")} />}
      </div>
      <p className="mt-2 text-[11px] italic leading-snug text-[#1c1712]/70">{tr("Added up from your rides, not measured. Look at the part itself to know how worn it is.")}</p>
    </div>
  );
}
