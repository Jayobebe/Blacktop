import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * The Binder shut: a lever-arch file in blue vinyl, the Logbook's cousin (same
 * ink outline, hard shadow and size) but its own thing: coloured index tabs out
 * of the side (one a kind of document it holds), the lever clip over the top,
 * a label card in its clear window, the spine's metal-rimmed finger hole and a
 * brass padlock tag (it opens with the alarm's pattern). Under a pointer the
 * tabs slide out, the lever lifts and the tag swings.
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
      {/* The paper inside, showing at the fore-edge. */}
      <div className="absolute right-[6px] top-[12%] bottom-[3%] w-4 rounded-r-sm border-2 border-black/75 bg-[#f6eed9] [background-image:repeating-linear-gradient(0deg,transparent_0,transparent_3px,rgba(0,0,0,0.12)_3px,rgba(0,0,0,0.12)_4px)]" />
      {/* Index tabs sticking out of the right-hand side, one a document kind. */}
      {shown.map((c, i) => (
        <div
          key={i}
          className="absolute right-0 w-4 h-7 rounded-r-md border-2 border-black/80 transition-transform duration-500 ease-out group-hover:translate-x-1.5"
          style={{ top: `${22 + i * 14}%`, background: c, transitionDelay: `${i * 40}ms` }}
        >
          <div className="absolute inset-y-1 right-[3px] w-[2px] rounded bg-white/45" />
        </div>
      ))}

      {/* The lever: a flat steel bar lying along the top edge on its hinge, lifting under a pointer. */}
      <div className="absolute left-[24%] top-[5.5%] z-[1] w-[50%] h-3.5 origin-[8px_50%] transition-transform duration-500 ease-out group-hover:-rotate-[12deg]">
        <div className="absolute inset-0 rounded-full border-2 border-black/85 bg-gradient-to-b from-zinc-100 via-zinc-300 to-zinc-500 shadow-[1px_2px_0_rgba(0,0,0,0.45)]">
          <div className="absolute left-4 right-2 top-[2px] h-[2px] rounded-full bg-white/90" />
        </div>
        <div className="absolute left-[3px] top-1/2 -translate-y-1/2 w-2 h-2 rounded-full border-2 border-black/80 bg-zinc-400" />
      </div>

      {/* Vinyl cover. */}
      <div className="absolute left-0 top-[9%] bottom-0 right-3 rounded-md border-[3px] border-black/85 bg-gradient-to-br from-[#3a68c2] via-[#264a94] to-[#152c63] shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden">
        {/* vinyl's texture and sheen */}
        <div className="absolute inset-0 opacity-[0.18] [background-image:radial-gradient(rgba(0,0,0,0.6)_1px,transparent_1.2px)] [background-size:4px_4px]" />
        <div className="absolute inset-0 bg-[linear-gradient(115deg,rgba(255,255,255,0.24)_0%,transparent_30%,transparent_70%,rgba(255,255,255,0.08)_100%)]" />
        {/* welded edge */}
        <div className="absolute inset-[5px] rounded-sm border border-white/20" />
        {/* the spine's metal-rimmed finger hole */}
        <div className="absolute left-1/2 -translate-x-1/2 bottom-[8%] w-10 h-10 rounded-full border-[3px] border-black/75 bg-gradient-to-br from-zinc-200 to-zinc-500 p-[3px]">
          <div className="w-full h-full rounded-full border-2 border-black/70 bg-[#0d1b3d] shadow-[inset_0_3px_5px_rgba(0,0,0,0.7)]" />
        </div>
        {/* the label card in its clear window */}
        <div className="absolute left-2.5 right-2.5 top-[15%] rounded-[4px] border-2 border-black/80 bg-white/25 p-[3px] shadow-[inset_0_1px_0_rgba(255,255,255,0.5)]">
          <div className="rounded-[2px] bg-[#fbf7ee] px-2 py-2.5 flex flex-col items-center [background-image:linear-gradient(transparent_70%,rgba(23,48,106,0.07)_70%)] [background-size:100%_8px]">
            <span className="text-[15px] font-black tracking-[0.2em] text-[#17306a]">{tr("BINDER")}</span>
            <div className="mt-1 h-[2px] w-14 bg-[#e5483b]/80" />
            <span className="mt-1.5 max-w-full truncate text-[9px] font-bold uppercase tracking-widest text-[#17306a]/80">{label}</span>
          </div>
        </div>
        {/* brass padlock on its string, swinging under a pointer */}
        <div className="absolute right-3 top-[54%] flex flex-col items-center origin-top transition-transform duration-500 ease-out group-hover:rotate-[14deg]">
          <div className="w-px h-3 bg-black/70" />
          <div className="relative w-6 h-5 rounded-[4px] border-2 border-black/85 bg-[linear-gradient(135deg,#f1d88e_0%,#c9a24e_50%,#8f6a26_100%)] shadow-[1px_2px_0_rgba(0,0,0,0.5)]">
            <div className="absolute left-1/2 -translate-x-1/2 -top-[8px] w-3.5 h-3 rounded-t-full border-2 border-b-0 border-black/85" />
            <div className="absolute left-1/2 top-[5px] -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-black/75" />
            <div className="absolute left-1/2 top-[8px] -translate-x-1/2 w-[2px] h-1.5 bg-black/75" />
          </div>
        </div>
      </div>
    </button>
  );
}
