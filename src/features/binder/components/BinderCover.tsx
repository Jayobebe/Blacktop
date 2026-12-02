import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * The Binder shut: a cartoon lever-arch file in blue vinyl, the Logbook's
 * cousin (same ink outline, hard shadow and size) but its own thing: coloured
 * index tabs sticking out of the side, the spine's finger hole and label, the
 * lever clip on top and a padlock tag (it opens with the alarm's pattern).
 */
export function BinderCover({ label, tabs, onOpen, className }: { label: string; tabs: string[]; onOpen: () => void; className?: string }) {
  const shown = (tabs.length ? tabs : ['#7cc4ff', '#ffd166', '#ff9fb2']).slice(0, 5);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={tr("Open the {0} binder", [label])}
      className={cn('group relative mx-auto block w-40 h-56 active:scale-[0.97] transition-transform', className)}
    >
      {/* Index tabs sticking out of the right-hand side, one a document kind. */}
      {shown.map((c, i) => (
        <div
          key={i}
          className="absolute right-0 w-4 h-7 rounded-r-md border-2 border-black/80 transition-transform duration-300 group-hover:translate-x-0.5"
          style={{ top: `${24 + i * 14}%`, background: c }}
        />
      ))}

      {/* The lever clip peeking over the top. */}
      <div className="absolute left-[38%] top-[5%] w-10 h-5 rounded-t-md border-2 border-black/80 bg-gradient-to-b from-zinc-200 to-zinc-400" />

      {/* Vinyl cover. */}
      <div className="absolute left-0 top-[9%] bottom-0 right-3 rounded-md border-[3px] border-black/85 bg-gradient-to-br from-[#3561b8] via-[#264a94] to-[#17306a] shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden">
        {/* vinyl sheen */}
        <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(255,255,255,0.18)_0%,transparent_32%,transparent_68%,rgba(255,255,255,0.08)_100%)]" />
        {/* welded edge */}
        <div className="absolute inset-1.5 rounded-sm border border-white/15" />
        {/* the spine's finger hole */}
        <div className="absolute left-1/2 -translate-x-1/2 bottom-[9%] w-9 h-9 rounded-full border-[3px] border-black/70 bg-[#0d1b3d] shadow-[inset_0_3px_4px_rgba(0,0,0,0.6)]">
          <div className="absolute inset-1 rounded-full border border-zinc-300/60" />
        </div>
        {/* the label card in its window */}
        <div className="absolute left-3 right-3 top-[18%] rounded-[3px] border-2 border-black/80 bg-[#fbf7ee] px-2 py-2.5 flex flex-col items-center">
          <span className="text-[15px] font-black tracking-[0.2em] text-[#17306a]">{tr("BINDER")}</span>
          <div className="mt-1 h-[2px] w-14 bg-[#17306a]/60" />
          <span className="mt-1.5 max-w-full truncate text-[9px] font-bold uppercase tracking-widest text-[#17306a]/75">{label}</span>
        </div>
        {/* padlock tag on a string */}
        <div className="absolute right-3 top-[56%] flex flex-col items-center">
          <div className="w-px h-3 bg-black/60" />
          <div className="relative w-5 h-4 rounded-[3px] border-2 border-black/80 bg-[#c9a24e]">
            <div className="absolute left-1/2 -translate-x-1/2 -top-[7px] w-3 h-2.5 rounded-t-full border-2 border-b-0 border-black/80" />
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1 h-1.5 rounded-sm bg-black/70" />
          </div>
        </div>
      </div>
    </button>
  );
}
