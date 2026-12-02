import { LifeBuoy } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useBinder, breakdownCover } from '../lib/binderStore';

/**
 * Ring the rider's breakdown cover, straight from the safety screens: the
 * number is read from the Binder's breakdown sleeve without opening it (a
 * stranded rider shouldn't need their pattern). Shown only when there is one,
 * in date, with a number.
 */
export function BreakdownCallButton({ className }: { className?: string }) {
  const { docs } = useBinder();
  const cover = breakdownCover(docs);
  if (!cover?.phone) return null;
  return (
    <a
      href={`tel:${cover.phone.replace(/[^\d+]/g, '')}`}
      className={cn('pressable min-h-[48px] w-full rounded-xl border border-[#f5b14a]/50 bg-[#f5b14a]/10 px-3 py-2 flex items-center gap-2.5', className)}
    >
      <LifeBuoy className="w-5 h-5 shrink-0 text-[#f5b14a]" />
      <span className="flex-1 min-w-0">
        <span className="block text-[13px] font-semibold leading-tight">{tr("Call breakdown cover")}</span>
        <span className="block text-[11px] text-muted-foreground truncate">{[cover.title, cover.ref].filter(Boolean).join(' · ')}</span>
      </span>
    </a>
  );
}
