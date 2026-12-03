import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * The viewing's book is a clipboard: a hardboard board with its grain, a steel
 * clip riveted on, a sheet of ruled paper with ticked boxes, a pencil under
 * the clip and a cardboard price tag on string. The same family as the
 * Logbook, Manuals and Binder covers (thick ink, a hard offset shadow, the
 * same size, the title set the same way). Under a pointer the sheet lifts at
 * its corner, the pencil rolls and the tag swings.
 */
export function ViewingCover({ name, price, onOpen, className }: { name: string; price?: string; onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={tr("Open the viewing notes for {0}", [name])}
      className={cn('group relative mx-auto block w-40 h-56 active:scale-[0.97] transition-transform', className)}
    >
      {/* The board */}
      <div className="absolute inset-x-[3%] top-[8%] bottom-0 rounded-xl border-[3px] border-black/85 bg-[radial-gradient(circle_at_30%_20%,#b98249_0%,#8c5a2b_50%,#5e3916_100%)] shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden">
        <div className="absolute inset-0 opacity-30 [background-image:repeating-linear-gradient(100deg,transparent_0,transparent_5px,rgba(0,0,0,0.35)_5px,rgba(0,0,0,0.35)_6px),repeating-linear-gradient(97deg,transparent_0,transparent_17px,rgba(255,220,170,0.25)_17px,rgba(255,220,170,0.25)_18px)]" />
        <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(255,235,200,0.16)_0%,transparent_40%)]" />
        {/* the hanging hole */}
        <div className="absolute left-1/2 bottom-2 -translate-x-1/2 w-6 h-2.5 rounded-full border-2 border-black/70 bg-[hsl(240_6%_4%)]" />
      </div>
      {/* A second sheet under the first */}
      <div className="absolute left-[12%] right-[9%] top-[18%] bottom-[7%] border-2 border-black/70 bg-[#efe9da] rotate-[2deg]" />
      {/* The sheet; its corner lifts under a pointer */}
      <div className="absolute left-[11%] right-[11%] top-[17%] bottom-[6%] origin-bottom-left transition-transform duration-500 ease-out group-hover:-rotate-[2deg]">
        <div className="relative h-full border-2 border-black/80 bg-[#fbf8f0] [background-image:repeating-linear-gradient(180deg,transparent_0,transparent_13px,rgba(42,86,184,0.22)_13px,rgba(42,86,184,0.22)_14px)]">
          <div className="absolute left-3 top-0 bottom-0 w-px bg-[#b3261e]/45" />
          <div className="absolute inset-x-0 top-[15%] flex flex-col items-center px-2">
            <span className="text-[14px] font-black leading-none tracking-[0.16em] text-[#2a2117]">{tr("VIEWING")}</span>
            <span className="mt-0.5 text-[9px] font-black tracking-[0.3em] text-[#2a2117]/75">{tr("NOTES")}</span>
            <span className="mt-2 max-w-full truncate font-typewriter text-[9px] uppercase text-[#2a2117]">{name}</span>
          </div>
          {/* Ticked and unticked boxes */}
          <div className="absolute left-4 right-3 top-[50%] space-y-[6px]">
            {[true, true, false, false].map((ticked, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <span className="relative h-2.5 w-2.5 shrink-0 border-[1.5px] border-black/70 bg-white">
                  {ticked && <span className="absolute -left-[1px] -top-[4px] text-[10px] font-black leading-none text-[#1d3a8a]">✓</span>}
                </span>
                <span className="h-[2px] bg-black/25" style={{ width: `${78 - i * 14}%` }} />
              </div>
            ))}
          </div>
          {/* a coffee ring */}
          <div className="absolute right-2 bottom-2 w-7 h-7 rounded-full border-[2px] border-[#7b4a1e]/25" />
        </div>
      </div>
      {/* The pencil, under the clip */}
      <div className="absolute left-[1%] top-[26%] w-3 h-[46%] origin-top -rotate-[4deg] transition-transform duration-500 ease-out group-hover:-rotate-[10deg]">
        <div className="absolute inset-x-0 top-0 h-[8%] rounded-t-sm border-2 border-b-0 border-black/80 bg-[#e98a9a]" />
        <div className="absolute inset-x-0 top-[8%] h-[6%] border-x-2 border-black/80 bg-zinc-300" />
        <div className="absolute inset-x-0 top-[14%] bottom-[14%] border-x-2 border-black/80 bg-[linear-gradient(90deg,#f2c230_0%,#ffd84d_45%,#d9a416_100%)]" />
        <div className="absolute inset-x-0 bottom-0 h-[14%] bg-[#f1d9b5] border-x-2 border-black/80 [clip-path:polygon(0_0,100%_0,50%_100%)]" />
      </div>
      {/* The clip, riveted to the board */}
      <div className="absolute left-1/2 top-0 h-[18%] w-[46%] -translate-x-1/2">
        <div className="absolute left-1/2 top-0 h-[55%] w-[46%] -translate-x-1/2 rounded-t-full border-[3px] border-b-0 border-black/85" />
        <div className="absolute inset-x-0 bottom-0 h-[62%] rounded-md border-[3px] border-black/85 bg-gradient-to-b from-[#f1f3f5] via-[#c3c9cf] to-[#8b939b] shadow-[1px_2px_0_rgba(0,0,0,0.45)]">
          <div className="absolute left-1.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-black/60" />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full bg-black/60" />
          <div className="absolute inset-x-3 top-[3px] h-[2px] rounded bg-white/80" />
        </div>
      </div>
      {/* The price tag, on its string from the clip */}
      {price && (
        <div className="absolute right-[-8%] top-[64%] origin-top-left rotate-[10deg] transition-transform duration-500 ease-out group-hover:rotate-[2deg]">
          <svg className="absolute -left-4 -top-3 h-5 w-6" viewBox="0 0 24 20" aria-hidden>
            <path d="M2 2 C 10 4, 14 12, 22 16" fill="none" stroke="#2a2117" strokeWidth="1.4" />
          </svg>
          <div className="relative rounded-sm border-2 border-black/85 bg-[#e9c98f] px-1.5 py-0.5 pl-3 shadow-[2px_3px_0_rgba(0,0,0,0.5)]">
            <span className="absolute left-1 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full border border-black/70 bg-[#fbf8f0]" />
            <span className="font-typewriter text-[11px] font-bold text-[#2a2117] tabular-nums">{price}</span>
          </div>
        </div>
      )}
    </button>
  );
}
