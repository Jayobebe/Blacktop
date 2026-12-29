/**
 * The Stats page's instruments (art bible: instruments), drawn as the Garage's
 * books are drawn: real objects with a thick ink line, a hard offset shadow and
 * their own material (chrome, paper, chalk, enamel, leather). Each takes `t`,
 * the arrival from 0 to 1 (useArrival), and draws its end state at 1. Peaks
 * that are hidden read "--" with the needle at rest.
 */
import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

const ACCENT = 'hsl(var(--accent))';
/**
 * The accent as ink on paper: a white (Pearl) or pale accent vanished on the
 * cream stock (the six-month calendar read empty), so it's darkened with ink
 * enough to show on paper whatever the accent.
 */
const INK_ACCENT = 'color-mix(in srgb, hsl(var(--accent)) 72%, #141414)';
const INK = '#141414';
const PAPER = '#f4f1ea';
const CREAM = '#e9e6dc';
const RED = '#e5483b';
const YELLOW = '#ffd43b';
const SHADOW = 'rgba(0,0,0,0.55)';
/** The hard offset shadow every object casts (the books' 4 by 5). */
const HARD = 'shadow-[4px_5px_0_rgba(0,0,0,0.55)]';
const INKED = 'border-[3px] border-black/85';
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** A round number a dial can end on: 1, 2 or 5 times a power of ten, at least `v`. */
export function niceMax(v: number): number {
  if (!(v > 0)) return 10;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

function Steel({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stopColor="#f6f8fa" />
      <stop offset="0.45" stopColor="#c3cad2" />
      <stop offset="0.55" stopColor="#9aa4ae" />
      <stop offset="1" stopColor="#e3e7eb" />
    </linearGradient>
  );
}

/** A screw head, for housings. */
function Screw({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('absolute w-2.5 h-2.5 rounded-full border border-black/80 bg-[radial-gradient(circle_at_35%_30%,#f4f6f8,#8c96a1)]', className)}>
      <span className="absolute left-[1px] right-[1px] top-1/2 h-px -translate-y-1/2 rotate-[35deg] bg-black/60" />
    </span>
  );
}

/**
 * The odometer: a crackle-black housing, a chrome bezel, cream rollers rolling
 * up to a whole number, the last roller red on white. The rollers are sized
 * from the screen's width as well (`--rh`), so five fit a 320 px phone.
 */
export function Odometer({ value, unit, t, big }: { value: number; unit: string; t: number; big?: boolean }) {
  // Whole figures on cream rollers, then the tenths on a red one after a point, as a real odometer reads.
  const tenths = Math.max(0, Math.round(value * 10));
  const digits = [...String(Math.floor(tenths / 10)).padStart(4, '0').split('').map(Number), tenths % 10];
  const many = digits.length > 5;
  // Sized to the card it's in (a container), or the screen in Wrapped.
  const rh = big ? (many ? 'min(3.75rem, 11vw)' : 'min(4.5rem, 13vw)') : many ? 'min(2.5rem, 15cqw)' : 'min(3rem, 19cqw)';
  return (
    <span
      className={cn('relative inline-flex flex-col items-center gap-[0.45em] self-center rounded-2xl bg-[#1d1e22] px-[0.9em] pt-[0.8em] pb-[0.6em]', INKED, HARD)}
      style={{
        ['--rh' as string]: rh,
        fontSize: `calc(${rh} * 0.3)`,
        backgroundImage: 'radial-gradient(rgba(255,255,255,0.07) 1px, transparent 1.2px), linear-gradient(180deg, rgba(255,255,255,0.08), transparent 45%)',
        backgroundSize: '4px 4px, 100% 100%',
      }}
    >
      <Screw className="left-1 top-1" />
      <Screw className="right-1 top-1" />
      <Screw className="left-1 bottom-1" />
      <Screw className="right-1 bottom-1" />
      <span className="relative rounded-lg border-2 border-black/85 p-[3px] bg-[linear-gradient(180deg,#f6f8fa,#aab3bc_55%,#dde2e6)]">
        <span className="relative flex gap-[2px] rounded-[5px] bg-black p-[2px]" aria-hidden>
          {digits.map((d, i) => {
            const last = i === digits.length - 1;
            return (
              <span key={i} className="contents">
              {last && <span className="self-end mb-[0.12em] w-[0.28em] h-[0.28em] rounded-full bg-[#fbfaf6]" />}
              <span className="relative overflow-hidden rounded-[4px]" style={{ height: 'var(--rh)', width: 'calc(var(--rh) * 0.7)', background: last ? '#fbfaf6' : CREAM }}>
                <span className="absolute inset-x-0 top-0 flex flex-col" style={{ transform: `translateY(calc(var(--rh) * ${-d * t}))` }}>
                  {Array.from({ length: 11 }, (_, n) => (
                    <span key={n} className="flex items-center justify-center font-black tabular-nums" style={{ height: 'var(--rh)', fontSize: 'calc(var(--rh) * 0.6)', color: last ? RED : INK }}>
                      {n % 10}
                    </span>
                  ))}
                </span>
                {/* the roller's curve */}
                <span className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.6),rgba(0,0,0,0.05)_30%,transparent_50%,rgba(0,0,0,0.05)_70%,rgba(0,0,0,0.6))]" />
              </span>
              </span>
            );
          })}
          {/* the glass over the window */}
          <span className="pointer-events-none absolute inset-0 rounded-[5px] bg-[linear-gradient(115deg,rgba(255,255,255,0.28)_0%,rgba(255,255,255,0.05)_35%,transparent_36%,transparent_70%,rgba(255,255,255,0.12)_71%,transparent_80%)]" />
        </span>
      </span>
      <span className="rounded-md border-2 border-black/85 bg-[linear-gradient(180deg,#f6f8fa,#aab3bc)] px-[0.35em] py-[0.1em] text-[max(10px,0.8em)] font-black uppercase tracking-[0.15em] text-[#1d1e22] shadow-[2px_2px_0_rgba(0,0,0,0.55)]">
        {unit}
      </span>
      <span className="sr-only">
        {(Math.round(value * 10) / 10).toFixed(1)} {unit}
      </span>
    </span>
  );
}

const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
};
const arc = (cx: number, cy: number, r: number, from: number, to: number) => {
  const [x0, y0] = polar(cx, cy, r, from);
  const [x1, y1] = polar(cx, cy, r, to);
  return `M${x0},${y0} A${r},${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1},${y1}`;
};

/**
 * A gauge: chrome bezel, black face, ticks and numerals, a redline, the reading
 * swept in the accent, a white needle on a chrome hub and the figure in a cream
 * window. `labels` go evenly round the 270 degrees; `red` is where the redline
 * starts (0 to 1); `mark` a second reading (an average) as an accent tick.
 */
export function Dial({
  fraction,
  figure,
  unit,
  mark,
  labels,
  red = 0.85,
  className,
  t,
}: {
  fraction: number | null;
  figure: string;
  unit?: string;
  mark?: number | null;
  labels?: string[];
  red?: number | null;
  className?: string;
  t: number;
}) {
  const id = useId().replace(/:/g, '');
  const f = clamp(fraction ?? 0) * t;
  const end = -135 + 270 * f;
  const C = 70;
  const tip = polar(C, C, 47, end);
  const tail = polar(C, C, 10, end + 180);
  const side = (d: number) => polar(C, C, 3.2, end + d);
  return (
    <span className={cn('relative mx-auto block w-full max-w-[11.5rem]', className)}>
      <svg viewBox="0 0 146 146" className="w-full overflow-visible" aria-hidden>
        <defs>
          <Steel id={`${id}s`} />
          <radialGradient id={`${id}f`} cx="0.5" cy="0.4" r="0.65">
            <stop offset="0" stopColor="#26282d" />
            <stop offset="1" stopColor="#101113" />
          </radialGradient>
        </defs>
        <circle cx={C + 4} cy={C + 5} r={67} fill={SHADOW} />
        <circle cx={C} cy={C} r={67} fill={`url(#${id}s)`} stroke={INK} strokeWidth={3} />
        <circle cx={C} cy={C} r={58} fill={`url(#${id}f)`} stroke={INK} strokeWidth={2.5} />
        {red != null && <path d={arc(C, C, 51, -135 + 270 * red, 135)} stroke={RED} strokeWidth={5} fill="none" />}
        {f > 0.002 && <path d={arc(C, C, 51, -135, end)} style={{ stroke: ACCENT }} strokeWidth={5} fill="none" />}
        {Array.from({ length: 41 }, (_, i) => {
          const a = -135 + (270 * i) / 40;
          const major = i % 5 === 0;
          const [x0, y0] = polar(C, C, major ? 45 : 49, a);
          const [x1, y1] = polar(C, C, 54, a);
          return <path key={i} d={`M${x0},${y0}L${x1},${y1}`} stroke={CREAM} strokeOpacity={major ? 0.95 : 0.5} strokeWidth={major ? 2 : 1} />;
        })}
        {labels?.map((l, i) => {
          const [x, y] = polar(C, C, 40, -135 + (270 * i) / Math.max(1, labels.length - 1));
          return (
            <text key={i} x={x} y={y + 3} textAnchor="middle" fontSize={8.5} fontWeight={800} fill={CREAM} fillOpacity={0.85}>
              {l}
            </text>
          );
        })}
        {mark != null && (() => {
          const a = -135 + 270 * clamp(mark);
          const [x0, y0] = polar(C, C, 43, a);
          const [x1, y1] = polar(C, C, 57, a);
          return <path d={`M${x0},${y0}L${x1},${y1}`} style={{ stroke: ACCENT }} strokeWidth={3} strokeLinecap="round" />;
        })()}
        {/* the window */}
        <rect x={C - 18} y={C + 24} width={36} height={19} rx={4} fill={CREAM} stroke={INK} strokeWidth={2} />
        <rect x={C - 16} y={C + 26} width={32} height={5} rx={2} fill="#000" fillOpacity={0.12} />
        <text x={C} y={C + 38.5} textAnchor="middle" fontSize={figure.length > 4 ? 9.5 : figure.length > 3 ? 11.5 : 13.5} fontWeight={900} fill={INK} className="tabular-nums">
          {figure}
        </text>
        {unit && (
          <text x={C} y={C + 53} textAnchor="middle" fontSize={7.5} fontWeight={800} letterSpacing={1.2} fill={CREAM} fillOpacity={0.7}>
            {unit.toUpperCase()}
          </text>
        )}
        {/* the needle and its hub */}
        <path d={`M${tip[0]},${tip[1]} L${side(90)[0]},${side(90)[1]} L${tail[0]},${tail[1]} L${side(-90)[0]},${side(-90)[1]} Z`} fill="#fbfaf6" stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
        <circle cx={C} cy={C} r={7} fill={`url(#${id}s)`} stroke={INK} strokeWidth={2} />
        {/* the glass */}
        <path d={arc(C, C, 52, -70, -10)} stroke="#fff" strokeOpacity={0.16} strokeWidth={7} fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** A receipt spike on a wooden block: a slip for each doubling of rides, the count on the top one. */
export function ReceiptPile({ count, label, t }: { count: number; label: string; t: number }) {
  const id = useId().replace(/:/g, '');
  const slips = Math.min(6, Math.max(1, Math.ceil(Math.log2(count + 1))));
  const drop = 1 - clamp(t);
  // The top slip's top edge, less a little: where the spike comes through.
  const tipY = 100 - (slips - 1) * 3 - 50 - 6;
  const tear = (x: number, y: number, w: number) => {
    let d = '';
    for (let i = 0; i <= 14; i++) d += ` L${x + w - (w * i) / 14},${y + (i % 2 ? 2.2 : 0)}`;
    return d;
  };
  return (
    <span className="relative mx-auto block w-full max-w-[8.5rem]">
      <svg viewBox={`0 ${tipY - 4} 120 ${128 - tipY}`} className="w-full overflow-visible" aria-hidden>
        <defs>
          <Steel id={`${id}s`} />
        </defs>
        {/* the block */}
        <rect x={27} y={108} width={70} height={16} rx={4} fill={SHADOW} />
        <rect x={23} y={103} width={70} height={16} rx={4} fill="#7a4a24" stroke={INK} strokeWidth={3} />
        <path d="M28,108 H86 M30,113 H80" stroke="#000" strokeOpacity={0.25} strokeWidth={1} />
        {/* the spike, below the slips */}
        <path d={`M58,104 V${tipY + 8}`} stroke={INK} strokeWidth={6} strokeLinecap="round" />
        <path d={`M58,104 V${tipY + 8}`} stroke={`url(#${id}s)`} strokeWidth={2.6} strokeLinecap="round" />
        {Array.from({ length: slips }, (_, i) => {
          const last = i === slips - 1;
          const y = 100 - i * 3;
          const turn = last ? -3 : (i % 2 ? 1 : -1) * (5 + ((i * 7) % 6));
          const w = last ? 78 : 74;
          const x = 58 - w / 2;
          const hgt = 50;
          const top = y - hgt;
          return (
            <g key={i} transform={`translate(0 ${-drop * (30 + i * 14)}) rotate(${turn} 58 ${top + 6})`} opacity={clamp(t * 1.6 - i * 0.1)}>
              <path d={`M${x},${top} H${x + w} V${y}${tear(x, y, w)} Z`} fill={last ? '#fbfaf6' : PAPER} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
              {!last && <path d={`M${x + 10},${top + 16} H${x + w - 10} M${x + 10},${top + 24} H${x + 40} M${x + 10},${top + 32} H${x + w - 18}`} stroke={INK} strokeOpacity={0.2} strokeWidth={1.5} />}
              {last && (
                <>
                  <text x={58} y={top + 26} textAnchor="middle" fontSize={26} fill={INK} className="font-receipt">
                    {count}
                  </text>
                  <text x={58} y={top + 39} textAnchor="middle" fontSize={10} letterSpacing={1.5} fill={INK} className="font-receipt">
                    {label.toUpperCase()}
                  </text>
                </>
              )}
              {/* where the spike goes through */}
              <circle cx={58} cy={top + 6} r={1.8} fill={INK} />
            </g>
          );
        })}
        {/* the spike's point, through the top slip */}
        <path d={`M58,${tipY + 9} L58,${tipY}`} stroke={INK} strokeWidth={5} strokeLinecap="round" />
        <path d={`M58,${tipY + 9} L58,${tipY}`} stroke={`url(#${id}s)`} strokeWidth={2} strokeLinecap="round" />
      </svg>
    </span>
  );
}

/** The last 26 weeks as a wall calendar's sheet: a square a day, the days ridden stamped in the accent. */
export function HeatGrid({ days, t, today = new Date() }: { days: Map<string, number>; t: number; today?: Date }) {
  const WEEKS = 26;
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) - (WEEKS - 1) * 7);
  let most = 0;
  const cells: Array<{ v: number; future: boolean; today: boolean }> = [];
  const months: Array<{ col: number; name: string }> = [];
  for (let w = 0; w < WEEKS; w++)
    for (let d = 0; d < 7; d++) {
      const day = new Date(monday);
      day.setDate(monday.getDate() + w * 7 + d);
      if (d === 0 && (w === 0 || day.getDate() <= 7) && w < WEEKS - 2)
        months.push({ col: w, name: day.toLocaleDateString(document.documentElement.lang || undefined, { month: 'short' }) });
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
      const v = days.get(key) ?? 0;
      most = Math.max(most, v);
      cells.push({ v, future: day > today, today: day.toDateString() === today.toDateString() });
    }
  if (months.length > 1 && months[1].col - months[0].col < 3) months.shift();
  const cols = { gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` };
  return (
    <span className={cn('relative block w-full rounded-md pt-0', INKED, HARD)} style={{ background: PAPER }} aria-hidden>
      {/* binder rings */}
      {[22, 78].map((x) => (
        <span key={x} className="absolute -top-2.5 z-[1] w-2.5 h-5 rounded-full border-2 border-black/85 bg-[linear-gradient(90deg,#f6f8fa,#8c96a1)]" style={{ left: `${x}%` }} />
      ))}
      <span className="block h-4 rounded-t-[3px] border-b-[3px] border-black/85" style={{ background: RED }} />
      <span className="relative block px-2.5 pb-2.5 pt-1.5">
        <span className="absolute inset-0 opacity-[0.06] [background-image:radial-gradient(#000_1px,transparent_1.2px)] [background-size:4px_4px]" />
        <span className="relative grid gap-[2px] mb-1" style={cols}>
          {months.map((m) => (
            <span key={m.col} className="text-[8px] font-black uppercase tracking-wide text-black/60 whitespace-nowrap" style={{ gridColumn: `${m.col + 1} / span 4` }}>
              {m.name}
            </span>
          ))}
        </span>
        <span className="relative grid grid-flow-col grid-rows-7 gap-[2px]" style={cols}>
          {cells.map((c, i) => {
            const col = Math.floor(i / 7);
            const lit = c.v > 0 && t >= (col + 1) / WEEKS - 0.02;
            return (
              <span
                key={i}
                className={cn('aspect-square rounded-[2px]', c.future ? 'bg-transparent' : 'bg-black/[0.07]', c.today && 'ring-[1.5px] ring-black/80')}
                style={lit ? { background: INK_ACCENT, opacity: 0.5 + 0.5 * Math.sqrt(c.v / (most || 1)) } : undefined}
              />
            );
          })}
        </span>
      </span>
    </span>
  );
}

/** A chalkboard in a wooden frame: the weeks in a row as a figure and as tally marks, a stick of chalk on the ledge. */
export function WeekBars({ streak, t }: { weeks?: boolean[]; streak: number; t: number }) {
  const shown = Math.min(streak, 20);
  const drawn = Math.floor(shown * clamp(t) + 0.0001);
  const marks: ReactNode[] = [];
  for (let i = 0; i < drawn; i++) {
    const group = Math.floor(i / 5);
    const inGroup = i % 5;
    const gx = 4 + group * 26;
    const wob = ((i * 7) % 5) - 2;
    marks.push(
      inGroup < 4 ? (
        <path key={i} d={`M${gx + inGroup * 5 + wob * 0.3},${8 + wob * 0.4} L${gx + inGroup * 5 - wob * 0.2},${34}`} />
      ) : (
        <path key={i} d={`M${gx - 3},${30} L${gx + 20},${11}`} />
      ),
    );
  }
  return (
    <span className={cn('relative block w-full rounded-lg p-[5px]', INKED, HARD)} style={{ background: 'linear-gradient(180deg,#9a6533,#7a4a24)' }}>
      <span className="relative flex items-center gap-3 rounded-[4px] border-2 border-black/70 px-3 py-2.5 min-h-[5.5rem]" style={{ background: 'radial-gradient(ellipse at 30% 20%, rgba(255,255,255,0.10), transparent 60%), #24372d' }}>
        <span className="font-black text-[44px] leading-none text-white/90 [text-shadow:0_0_1.5px_rgba(255,255,255,0.8)] tabular-nums">{Math.round(streak * Math.min(1, t))}</span>
        <svg viewBox="0 0 110 40" className="flex-1 min-w-0 max-w-[9rem]" aria-hidden>
          <g stroke="#fff" strokeOpacity={0.85} strokeWidth={2.4} strokeLinecap="round" fill="none">
            {marks}
          </g>
        </svg>
        {/* chalk dust */}
        <span className="pointer-events-none absolute inset-x-3 bottom-1 h-3 rounded-full bg-white/[0.07] blur-[3px]" />
      </span>
      {/* the stick of chalk on the ledge */}
      <span className="absolute right-6 bottom-[1px] w-6 h-[5px] rounded-[2px] border border-black/60 bg-[#fbfaf6]" />
    </span>
  );
}

/** Rows with a bar each, longest first (plain, for small spaces). */
export function Bars({ rows, t }: { rows: Array<{ label: string; value: number; text: string }>; t: number }) {
  const most = Math.max(1, ...rows.map((r) => r.value));
  return (
    <span className="flex flex-col gap-1.5 w-full">
      {rows.map((r, i) => (
        <span key={i} className="flex flex-col gap-0.5">
          <span className="flex items-baseline gap-2 text-xs">
            <span className="flex-1 min-w-0 break-words">{r.label}</span>
            <span className="font-mono text-muted-foreground shrink-0">{r.text}</span>
          </span>
          <span className="h-1.5 rounded-full bg-muted overflow-hidden">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.value / most) * 100 * Math.min(1, t)}%` }} />
          </span>
        </span>
      ))}
    </span>
  );
}

/** A green direction sign on two posts: a place a row, how often, sliding in. */
export function RoadSign({ rows, t }: { rows: Array<{ label: string; text: string }>; t: number }) {
  return (
    <span className="relative block w-full max-w-[20rem] mx-auto pb-5">
      {/* posts */}
      {[22, 72].map((x) => (
        <span key={x} className="absolute bottom-0 h-8 w-2.5 border-2 border-black/85 bg-[linear-gradient(90deg,#e3e7eb,#8c96a1)]" style={{ left: `${x}%` }} />
      ))}
      <span className={cn('relative block rounded-xl p-[3px]', INKED, HARD)} style={{ background: '#0b6b3a' }}>
        <span className="block rounded-[9px] border-2 border-white/95 px-3 py-2">
          {rows.map((r, i) => (
            <span
              key={i}
              className="flex items-center gap-2 py-[3px] text-white font-extrabold text-[14px] leading-tight"
              style={{ opacity: clamp(t * 2 - i * 0.2), transform: `translateX(${(1 - clamp(t * 1.4 - i * 0.1)) * -10}px)` }}
            >
              <span className="text-[11px]">{i % 2 ? '↗' : '→'}</span>
              <span className="flex-1 min-w-0 truncate">{r.label}</span>
              <span className="tabular-nums text-[13px]">{r.text}</span>
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

/** A roadside milestone: how many great roads ridden, of how many. */
export function Milestone({ figure, of, t }: { figure: number; of: number; t: number }) {
  return (
    <span className="relative flex flex-col items-center w-full" style={{ transform: `translateY(${(1 - clamp(t)) * 26}px)`, opacity: clamp(t * 2) }}>
      <span
        className={cn('relative flex flex-col items-center w-[6.4rem] rounded-t-[3.2rem] rounded-b-[3px] overflow-hidden pb-2.5', INKED, HARD)}
        style={{ background: 'radial-gradient(rgba(0,0,0,0.10) 1px, transparent 1.3px) 0 0 / 5px 5px, linear-gradient(100deg,#f1ede2,#cfc9ba)' }}
      >
        <span className="w-full h-9 border-b-[3px] border-black/85" style={{ background: '#c8372d' }}>
          <svg viewBox="0 0 40 14" className="mx-auto mt-3 h-[14px]" aria-hidden>
            <path d="M4 13 L14 3 L20 9 L26 4 L36 13 Z" fill="#fff" stroke="#111" strokeWidth="1.6" strokeLinejoin="round" />
          </svg>
        </span>
        <span className="mt-1.5 font-mono text-[34px] leading-none font-black text-[#1a1614]">{figure}</span>
        <span className="mt-0.5 font-mono text-[12px] font-bold text-[#1a1614]/70">/ {of}</span>
      </span>
      <svg viewBox="0 0 120 10" className="w-[8.5rem] -mt-[5px]" aria-hidden>
        <path d="M2 9 L10 3 L15 9 L22 2 L28 9 L36 4 L44 9 L70 9 L78 3 L84 9 L92 2 L99 9 L108 4 L118 9 Z" fill="#4f7a3a" stroke="#111" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** Leather key tags on steel rings: a vehicle a tag, its distance stamped on. */
export function KeyTags({ rows, t }: { rows: Array<{ label: string; text: string }>; t: number }) {
  return (
    <span className="flex flex-col gap-2.5 w-full">
      {rows.map((r, i) => (
        <span key={i} className="relative flex items-center" style={{ transform: `rotate(${i % 2 ? 1.2 : -1.2}deg) translateY(${(1 - clamp(t * 1.5 - i * 0.15)) * 8}px)`, opacity: clamp(t * 2 - i * 0.2) }}>
          <span className="relative z-[1] -mr-2 w-6 h-6 rounded-full border-[3px] border-black/85 bg-transparent shadow-[inset_0_0_0_2px_#c3cad2]" />
          <span
            className={cn('flex-1 min-w-0 flex items-center gap-2 rounded-r-xl rounded-l-md pl-4 pr-3 py-2', INKED, HARD)}
            style={{ background: 'linear-gradient(180deg,#8a4a26,#6a3519)', backgroundImage: 'radial-gradient(rgba(0,0,0,0.18) 1px, transparent 1.2px), linear-gradient(180deg,#8a4a26,#6a3519)', backgroundSize: '3px 3px, 100% 100%' }}
          >
            <span className="w-2 h-2 rounded-full border-2 border-black/80 bg-[#c3cad2] shrink-0" />
            <span className="flex-1 min-w-0 truncate text-[13px] font-black uppercase tracking-wide text-[#f3dcc0] [text-shadow:0_1px_0_rgba(0,0,0,0.6)]">{r.label}</span>
            <span className="shrink-0 font-mono text-[12px] font-bold text-[#f3dcc0]/85">{r.text}</span>
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * A travel poster of Everest: a sunset sky with the sun behind the summit, a
 * faceted peak with its snow, a far range and green foothills. What's been
 * climbed (the part past the last whole Everest) fills the altimeter down the
 * side, and a dotted line runs across from it to a flag on the ridge at that
 * height; a sticker for every whole Everest.
 */
export function Mountain({ fraction, times, t }: { fraction: number; times: number; t: number }) {
  const id = useId().replace(/:/g, '');
  const f = clamp(fraction) * clamp(t);
  const BASE = 100;
  const TOP = 24;
  const level = BASE - (BASE - TOP) * f;
  const ridge: Array<[number, number]> = [[30, 100], [62, 58], [70, 64], [94, 24]];
  const peak = 'M30,100 L62,58 L70,64 L94,24 L110,48 L118,42 L146,100 Z';
  // The point on the left ridge at that height, climbing over the dip.
  let flag: [number, number] = ridge[0];
  for (let i = 1; i < ridge.length; i++) {
    const [x0, y0] = ridge[i - 1];
    const [x1, y1] = ridge[i];
    if (y1 >= level && i < ridge.length - 1) {
      flag = [x1, y1];
      continue;
    }
    const k = y0 === y1 ? 1 : clamp((y0 - level) / (y0 - y1));
    flag = [x0 + (x1 - x0) * k, y0 + (y1 - y0) * k];
    break;
  }
  return (
    <span className="relative block w-full max-w-[13rem] mx-auto">
      <svg viewBox="0 0 160 112" className="w-full overflow-visible" aria-hidden>
        <defs>
          <linearGradient id={`${id}k`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#f08a5d" />
            <stop offset="0.55" stopColor="#f7c38a" />
            <stop offset="1" stopColor="#fbe7c6" />
          </linearGradient>
          <clipPath id={`${id}c`}>
            <rect x={2} y={2} width={156} height={106} rx={5} />
          </clipPath>
        </defs>
        <rect x={6} y={7} width={156} height={106} rx={5} fill={SHADOW} />
        <g clipPath={`url(#${id}c)`}>
          <rect x={0} y={0} width={160} height={112} fill={`url(#${id}k)`} />
          {/* the sun, with its rays, behind the summit */}
          <g stroke="#fff3d6" strokeOpacity={0.55} strokeWidth={3}>
            {Array.from({ length: 9 }, (_, i) => {
              const [x, y] = polar(112, 54, 48, -80 + i * 20);
              return <path key={i} d={`M112,54 L${x},${y}`} />;
            })}
          </g>
          <circle cx={112} cy={54} r={20} fill={YELLOW} stroke={INK} strokeWidth={2} />
          {/* the far range */}
          <path d="M-4,100 L18,74 L34,82 L52,64 L72,80 L126,58 L142,70 L164,62 L164,112 L-4,112 Z" fill="#8a9ac0" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          {/* the peak, its sunlit face lighter */}
          <path d={peak} fill="#2f3d5c" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
          <path d="M94,24 L110,48 L118,42 L146,100 L104,100 L98,62 Z" fill="#4a5c85" />
          <path d="M70,64 L82,82 L76,100 M98,62 L92,86" fill="none" stroke={INK} strokeOpacity={0.35} strokeWidth={1.2} />
          {/* snow on the summit and down its gullies */}
          <path d="M83,42 L94,24 L105,40 L100,38 L97,44 L93,39 L88,45 Z" fill="#fbfaf6" stroke={INK} strokeWidth={1.8} strokeLinejoin="round" />
          <path d="M108,46 L111,51 L114,47 M65,61 L67,66" fill="none" stroke="#fbfaf6" strokeWidth={2} strokeLinecap="round" />
          <path d={peak} fill="none" stroke={INK} strokeWidth={2.5} strokeLinejoin="round" />
          {/* foothills */}
          <path d="M-2,98 Q30,88 62,97 T124,95 T164,94 L164,112 L-2,112 Z" fill="#2f5a3a" stroke={INK} strokeWidth={2} strokeLinejoin="round" />
          {/* the altimeter down the side, and the line across to the flag */}
          <rect x={8} y={TOP} width={9} height={BASE - TOP} rx={4.5} fill="#fbfaf6" stroke={INK} strokeWidth={2} />
          {f > 0.005 && <rect x={9.5} y={level} width={6} height={Math.max(0, BASE - 1.5 - level)} rx={3} style={{ fill: INK_ACCENT }} />}
          {[0.25, 0.5, 0.75].map((q) => (
            <path key={q} d={`M17,${BASE - (BASE - TOP) * q} h3`} stroke={INK} strokeWidth={1.4} />
          ))}
          {f > 0.01 && (
            <>
              <path d={`M20,${level} L${flag[0]},${flag[1]}`} stroke="#fbfaf6" strokeWidth={1.4} strokeDasharray="2 2.5" strokeLinecap="round" />
              <g transform={`translate(${flag[0]} ${flag[1]})`}>
                <path d="M0,0 V-14" stroke={INK} strokeWidth={1.8} strokeLinecap="round" />
                <path d="M0,-14 L11,-10.5 L0,-7 Z" fill={RED} stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
              </g>
            </>
          )}
        </g>
        <rect x={2} y={2} width={156} height={106} rx={5} fill="none" stroke={INK} strokeWidth={3} />
      </svg>
      {times > 0 && (
        <span className="absolute -top-2 -right-2 w-10 h-10 rounded-full border-[3px] border-black/85 flex items-center justify-center rotate-12 font-black text-[13px] text-black/90 shadow-[2px_2px_0_rgba(0,0,0,0.55)]" style={{ background: YELLOW }}>
          ×{times}
        </span>
      )}
    </span>
  );
}

/** A pale yellow protractor seen from behind the vehicle: the deepest lean each side as an ink line, the bike leaning the deeper way. */
export function LeanGauge({ left, right, hidden, t }: { left: number; right: number; hidden: boolean; t: number }) {
  const l = hidden ? 0 : Math.min(70, left) * t;
  const r = hidden ? 0 : Math.min(70, right) * t;
  const deeper = r >= l ? r : -l;
  const C: [number, number] = [70, 82];
  const needle = (deg: number) => {
    const [x, y] = polar(C[0], C[1], 62, deg);
    return `M${C[0]},${C[1]} L${x},${y}`;
  };
  const half = `M6,82 A64,64 0 0 1 134,82 Z`;
  return (
    <span className="block w-full max-w-[12.5rem] mx-auto">
      <svg viewBox="0 0 140 92" className="w-full overflow-visible" aria-hidden>
        <path d={half} fill={SHADOW} transform="translate(4 5)" />
        <path d={half} fill="#f6e7a8" fillOpacity={0.95} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
        <path d={arc(C[0], C[1], 46, -90, 90)} fill="none" stroke={INK} strokeOpacity={0.3} strokeWidth={1} />
        {Array.from({ length: 19 }, (_, i) => {
          const a = -90 + i * 10;
          const major = i % 3 === 0;
          const [x0, y0] = polar(C[0], C[1], major ? 54 : 58, a);
          const [x1, y1] = polar(C[0], C[1], 63, a);
          return <path key={i} d={`M${x0},${y0}L${x1},${y1}`} stroke={INK} strokeWidth={major ? 1.6 : 0.9} />;
        })}
        {[-60, -30, 0, 30, 60].map((a) => {
          const [x, y] = polar(C[0], C[1], 47, a);
          return (
            <text key={a} x={x} y={y + 3} textAnchor="middle" fontSize={7.5} fontWeight={800} fill={INK} fillOpacity={0.7}>
              {Math.abs(a)}
            </text>
          );
        })}
        {!hidden && l > 0 && <path d={needle(-l)} stroke={deeper < 0 ? RED : INK} strokeWidth={2} strokeOpacity={deeper < 0 ? 1 : 0.5} />}
        {!hidden && r > 0 && <path d={needle(r)} stroke={deeper > 0 ? RED : INK} strokeWidth={2} strokeOpacity={deeper > 0 ? 1 : 0.5} />}
        {/* the bike from behind, leaning: tyre, tail, rider, helmet */}
        <g transform={`rotate(${deeper} ${C[0]} ${C[1]})`} stroke={INK} strokeWidth={2} strokeLinejoin="round">
          <rect x={65.5} y={60} width={9} height={23} rx={4.5} fill="#1d1e22" />
          <path d="M60,62 L80,62 L77,52 L63,52 Z" style={{ fill: INK_ACCENT }} />
          <path d="M62,52 L78,52 L75,38 L65,38 Z" fill="#3d4a66" />
          <circle cx={70} cy={32} r={7} fill="#fbfaf6" />
          <path d="M64,31 H76" stroke={INK} strokeWidth={2.4} />
        </g>
        <circle cx={C[0]} cy={C[1]} r={2.5} fill={INK} />
      </svg>
    </span>
  );
}

/** Solo, convoy and passenger miles as one enamel ring with an ink line, a hub in the middle. */
export function TogetherRing({ parts, centre, t }: { parts: Array<{ value: number; colour: string }>; centre?: string; t: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1;
  let at = 0;
  const C = 2 * Math.PI * 38;
  return (
    <svg viewBox="0 0 104 104" className="w-28 h-28 shrink-0 overflow-visible" aria-hidden>
      <circle cx={55} cy={56} r={47} fill={SHADOW} />
      <circle cx={51} cy={51} r={47} fill={INK} />
      <g transform="rotate(-90 51 51)">
        <circle cx={51} cy={51} r={38} stroke="#2a2c31" strokeWidth={14} fill="none" />
        {parts.map((p, i) => {
          const len = (p.value / total) * C * Math.min(1, t);
          const el = <circle key={i} cx={51} cy={51} r={38} style={{ stroke: p.colour }} strokeWidth={14} fill="none" strokeDasharray={`${len} ${C}`} strokeDashoffset={-at} />;
          at += len;
          return el;
        })}
      </g>
      <circle cx={51} cy={51} r={29} fill={PAPER} stroke={INK} strokeWidth={3} />
      {centre && (
        <text x={51} y={56} textAnchor="middle" fontSize={15} fontWeight={900} fill={INK}>
          {centre}
        </text>
      )}
    </svg>
  );
}

/** A report card's corner: the grade in a red rubber stamp. */
export function GradeStamp({ grade, t }: { grade: string; t: number }) {
  return (
    <span className={cn('relative mx-auto block w-32 h-24 rounded-md -rotate-2', INKED, HARD)} style={{ background: PAPER }}>
      <span className="absolute inset-x-0 top-0 h-full opacity-60 [background-image:repeating-linear-gradient(180deg,transparent_0,transparent_11px,rgba(42,86,184,0.25)_11px,rgba(42,86,184,0.25)_12px)]" />
      <span className="absolute left-4 inset-y-0 w-px bg-[#e5483b]/50" />
      <span
        className="absolute left-1/2 top-1/2 w-16 h-16 rounded-full border-[3px] flex items-center justify-center font-black text-[34px] leading-none"
        style={{
          borderColor: RED,
          color: RED,
          transform: `translate(-50%,-50%) rotate(-12deg) scale(${1.25 - 0.25 * Math.min(1, t)})`,
          opacity: Math.min(1, t * 1.4),
          mixBlendMode: 'multiply',
        }}
      >
        {grade}
      </span>
    </span>
  );
}

/** A chrome bezel round anything round (the G meter). */
export function Bezel({ children }: { children: ReactNode }) {
  return (
    <span className={cn('relative mx-auto block w-full max-w-[11rem] aspect-square rounded-full p-[7px]', INKED, HARD)} style={{ background: 'linear-gradient(160deg,#f6f8fa,#9aa4ae 55%,#e3e7eb)' }}>
      <span className="flex h-full w-full items-center justify-center rounded-full border-[2.5px] border-black/85 bg-[radial-gradient(circle_at_50%_40%,#26282d,#101113)] p-1.5 overflow-hidden">{children}</span>
    </span>
  );
}
