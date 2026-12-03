import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Flag, RefreshCw, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { PixelLoader } from '@/components/PixelLoader';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { saleUrl } from '../lib/salePacks';

interface Row {
  id: string;
  status: 'live' | 'sold';
  title: string;
  views: number;
  created_at: string;
  expires_at: string;
  reports: Array<{ reason: string; note: string | null; at: string }>;
}

const rpc = (name: string, args?: Record<string, unknown>) => supabase.rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: unknown }>;
const day = (s: string) => new Date(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function reasonName(r: string): string {
  switch (r) {
    case 'scam':
      return tr("It looks like a scam");
    case 'not_theirs':
      return tr("It isn't theirs to sell");
    case 'wrong':
      return tr("The details are wrong");
    case 'offensive':
      return tr("Something offensive in it");
    default:
      return tr("Something else");
  }
}

/**
 * The owner's look over every sale pack: the reported ones first, with what
 * buyers said, Open, Dismiss reports and Take down. Under the Speedshop survey
 * on the owner's demo account; the server answers nobody else.
 */
export function OwnerSalePanel() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [removing, setRemoving] = useState<Row | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await rpc('owner_sale_packs');
    setLoading(false);
    setRows(error || !Array.isArray(data) ? [] : (data as Row[]));
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const remove = async () => {
    const r = removing;
    setRemoving(null);
    if (!r) return;
    const { data, error } = await rpc('owner_remove_sale_pack', { _id: r.id });
    if (error || !data) toast.error(tr("Couldn't take it down"));
    else {
      toast.success(tr("Taken down"));
      setRows((all) => all?.filter((x) => x.id !== r.id) ?? null);
    }
  };
  const dismiss = async (r: Row) => {
    const { error } = await rpc('owner_dismiss_sale_reports', { _id: r.id });
    if (error) toast.error(tr("Couldn't reach Blacktop. Try again in a moment."));
    else setRows((all) => all?.map((x) => (x.id === r.id ? { ...x, reports: [] } : x)) ?? null);
  };

  const reported = rows?.filter((r) => r.reports.length).length ?? 0;
  return (
    <section className="rounded-[18px] p-4 landscape:p-3 border border-accent/40 bg-card/50 animate-slide-up">
      <div className="flex items-center gap-2 mb-1">
        <Tag className="w-[18px] h-[18px] text-accent-2" />
        <p className="text-[14px] font-semibold flex-1">{tr("Sale packs")}</p>
        <button type="button" onClick={() => void load()} className="touch-target rounded-lg text-muted-foreground hover:text-foreground" aria-label={tr("Refresh")}>
          {loading ? <PixelLoader className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground mb-3">
        {rows ? tr("{0} up, {1} reported. Reported ones first.", [rows.length, reported]) : tr("Loading…")}
      </p>
      {rows && rows.length > 0 && (
        <ul className="rounded-xl border border-border divide-y divide-border/60">
          {rows.map((r) => (
            <li key={r.id} className="px-3 py-2.5 space-y-1.5">
              <div className="flex items-baseline gap-2">
                <p className="flex-1 min-w-0 text-[13px] font-semibold break-words">{r.title || r.id}</p>
                <span className={cn('text-[10px] font-bold uppercase', r.status === 'sold' ? 'text-muted-foreground' : 'text-accent')}>{r.status === 'sold' ? tr("Sold") : tr("Live")}</span>
              </div>
              <p className="text-[10.5px] text-muted-foreground tabular-nums">
                {tr("Seen {0} times", [r.views])} · {day(r.created_at)} → {day(r.expires_at)}
              </p>
              {r.reports.map((rep, i) => (
                <p key={i} className="flex gap-1.5 text-[11.5px]">
                  <Flag className="w-3.5 h-3.5 shrink-0 text-destructive mt-0.5" />
                  <span className="min-w-0 break-words">
                    <b>{reasonName(rep.reason)}</b>
                    {rep.note ? `: ${rep.note}` : ''}
                  </span>
                </p>
              ))}
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                <a href={saleUrl(r.id)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-border text-[11.5px] font-semibold">
                  <ExternalLink className="w-3.5 h-3.5" /> {tr("Open")}
                </a>
                {r.reports.length > 0 && (
                  <button type="button" onClick={() => void dismiss(r)} className="min-h-[36px] px-2.5 rounded-lg border border-border text-[11.5px] font-semibold">
                    {tr("Dismiss reports")}
                  </button>
                )}
                <button type="button" onClick={() => setRemoving(r)} className="inline-flex items-center gap-1 min-h-[36px] px-2.5 rounded-lg border border-destructive/60 text-destructive text-[11.5px] font-semibold">
                  <Trash2 className="w-3.5 h-3.5" /> {tr("Take down")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <AlertDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Take down {0}?", [removing?.title || ''])}</AlertDialogTitle>
            <AlertDialogDescription>{tr("The page is deleted for good and its link stops working.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>{tr("Take down")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
