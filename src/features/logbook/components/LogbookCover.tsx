import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const GOLD = '#f0cf83';
const BRASS = 'linear-gradient(135deg, #f1d88e 0%, #c9a24e 45%, #8f6a26 100%)';

/**
 * The logbook shut: a leather-bound book, receipts spilling out of the top.
 * Raised bands across the spine, gold-blocked lettering in a tooled frame,
 * brass corners with their rivets, a strap with a press stud and a red ribbon
 * marker out of the foot. Under a pointer the receipts rise, the ribbon swings
 * and the strap lifts.
 */
export function LogbookCover({ vehicleName, onOpen, className }: { vehicleName: string; onOpen: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={tr("Open the {0} logbook", [vehicleName])}
      className={cn('group relative mx-auto block w-40 h-56 active:scale-[0.97] transition-transform', className)}
    >
      {/* Receipts overflowing from the pages, rising under a pointer. */}
      {[
        { left: '16%', rot: -14, top: '-1%', h: '32%', lift: 'group-hover:-translate-y-2' },
        { left: '42%', rot: 5, top: '-6%', h: '36%', lift: 'group-hover:-translate-y-3' },
        { left: '64%', rot: 17, top: '2%', h: '28%', lift: 'group-hover:-translate-y-1.5' },
      ].map((r, i) => (
        <div key={i} className="absolute w-12 transition-transform duration-500 ease-out" style={{ left: r.left, top: r.top, height: r.h }}>
          <div
            className={cn('relative h-full rounded-[3px] border-2 border-black/80 bg-[#fbf7ee] shadow-[1px_2px_0_rgba(0,0,0,0.35)] transition-transform duration-500 ease-out', r.lift)}
            style={{ rotate: `${r.rot}deg` }}
          >
            <div className="mx-1.5 mt-2 space-y-[3px]">
              <div className="h-[2px] bg-black/45 w-3/4" />
              <div className="h-[2px] bg-black/20" />
              <div className="h-[2px] bg-black/20 w-2/3" />
              <div className="h-[2px] bg-black/20 w-5/6" />
              <div className="mt-1.5 h-[2px] bg-black/45 w-1/2 ml-auto" />
            </div>
            {/* the torn edge */}
            <div className="absolute -top-[3px] inset-x-0 h-[5px] [background:radial-gradient(circle_at_3px_0,transparent_2.5px,#fbf7ee_2.6px)_0_0/6px_5px_repeat-x]" />
          </div>
        </div>
      ))}

      {/* Page block peeking out on the right. */}
      <div className="absolute right-0 top-[16%] bottom-[3%] w-[92%] rounded-r-lg border-2 border-black/80 bg-[#efe3c4] [background-image:repeating-linear-gradient(0deg,transparent_0,transparent_3px,rgba(0,0,0,0.12)_3px,rgba(0,0,0,0.12)_4px)]" />

      {/* The ribbon marker out of the foot. */}
      <div className="absolute left-[58%] bottom-[-7%] w-3 h-8 origin-top transition-transform duration-500 ease-out group-hover:rotate-[9deg]">
        <div className="h-full border-2 border-black/80 bg-gradient-to-b from-[#c4312b] to-[#8f1d18] [clip-path:polygon(0_0,100%_0,100%_100%,50%_78%,0_100%)]" />
      </div>

      {/* Leather cover. */}
      <div className="absolute left-0 top-[14%] bottom-0 right-[4%] rounded-l-md rounded-r-xl border-[3px] border-black/85 shadow-[4px_5px_0_rgba(0,0,0,0.55)] overflow-hidden bg-[radial-gradient(circle_at_30%_25%,#9a5630_0%,#7a4020_45%,#4a230e_100%)]">
        {/* leather grain and a worn sheen */}
        <div className="absolute inset-0 opacity-25 [background-image:radial-gradient(rgba(0,0,0,0.55)_1px,transparent_1.2px),radial-gradient(rgba(255,220,170,0.25)_1px,transparent_1.2px)] [background-size:5px_5px,7px_7px] [background-position:0_0,2px_3px]" />
        <div className="absolute inset-0 bg-[linear-gradient(120deg,rgba(255,235,200,0.14)_0%,transparent_35%,transparent_75%,rgba(0,0,0,0.25)_100%)]" />
        {/* spine with its raised bands */}
        <div className="absolute left-0 top-0 bottom-0 w-[18px] bg-gradient-to-r from-[#2e1405] via-[#4f260f] to-[#3b1b09] border-r-2 border-black/60">
          {[18, 38, 62, 82].map((t) => (
            <div key={t} className="absolute inset-x-0 h-[5px] border-y border-black/60 bg-gradient-to-b from-[#6b3a1d] to-[#3b1b09]" style={{ top: `${t}%` }} />
          ))}
        </div>
        {/* the tooled frame: a stitched line inside a gold rule */}
        <div className="absolute left-[26px] right-2 top-2 bottom-2 rounded-lg border-[1.5px] border-[#e2b877]/55" />
        <div className="absolute left-[30px] right-[12px] top-[12px] bottom-[12px] rounded-md border-[1.5px] border-dashed border-[#e2b877]/45" />
        {/* brass corners with a rivet each */}
        {[
          'right-0 top-0 rounded-bl-[10px] border-l-2 border-b-2',
          'right-0 bottom-0 rounded-tl-[10px] border-l-2 border-t-2',
        ].map((c, i) => (
          <div key={i} className={cn('absolute w-[22px] h-[22px] border-black/75', c)} style={{ background: BRASS }}>
            <div className={cn('absolute w-[5px] h-[5px] rounded-full bg-[#5a3f12] shadow-[inset_0_1px_0_rgba(255,255,255,0.4)]', i ? 'right-[5px] bottom-[5px]' : 'right-[5px] top-[5px]')} />
          </div>
        ))}
        {/* gold-blocked title plate */}
        <div className="absolute left-[24px] right-1.5 top-[22%] flex flex-col items-center">
          <span className="text-[8px] font-black tracking-[0.4em] text-[#f0cf83]/70">✦ ✦ ✦</span>
          <span className="mt-1 text-[17px] font-black tracking-[0.2em] [text-shadow:0_2px_0_rgba(0,0,0,0.6),0_-1px_0_rgba(255,236,190,0.35)]" style={{ color: GOLD }}>
            {tr("LOGBOOK")}
          </span>
          <div className="mt-1 flex items-center gap-1.5">
            <span className="h-[2px] w-6 bg-[#f0cf83]/70" />
            <span className="w-1.5 h-1.5 rotate-45 bg-[#f0cf83]/80" />
            <span className="h-[2px] w-6 bg-[#f0cf83]/70" />
          </div>
          <span className="mt-2 max-w-[90%] truncate text-[9px] font-bold uppercase tracking-widest text-[#f0cf83]/85">{vehicleName}</span>
        </div>
      </div>

      {/* The strap round the fore-edge, with its press stud; it lifts under a pointer. */}
      <div className="absolute right-0 top-[60%] w-10 h-6 origin-right transition-transform duration-500 ease-out group-hover:-rotate-[10deg] group-hover:translate-x-0.5">
        <div className="absolute inset-0 rounded-l-lg border-2 border-black/80 bg-gradient-to-b from-[#5a2c13] to-[#2e1405] shadow-[1px_2px_0_rgba(0,0,0,0.45)]">
          <div className="absolute left-1 right-1 top-1/2 -translate-y-1/2 h-0 border-t border-dashed border-[#e2b877]/50" />
          <div className="absolute left-1.5 top-1/2 -translate-y-1/2 w-3 h-3 rounded-full border-2 border-black/70" style={{ background: BRASS }} />
        </div>
      </div>
    </button>
  );
}
