import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Circle, Info, Search } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useHereCountry, useHomeCountry } from '@/lib/riderCountry';
import { useExperience } from '@/features/experience';
import { useBinder, holds } from '../lib/binderStore';
import { ABROAD_COUNTRIES, abroadList, abroadRegion, countryName } from '../lib/abroad';
import { touchBinder } from '../lib/unlock';

const PICKED_KEY = 'blacktop_binder_abroad';

/**
 * What you need abroad: pick a country (where the rider is, if that's abroad;
 * else the one picked last) and see what to carry, ticked against the Binder,
 * then what that country asks, each line naming the official page it's from.
 */
export function AbroadSheet({ open, onClose, owners, lang, initial }: { open: boolean; onClose: () => void; owners: string[]; lang: string; initial?: string | null }) {
  const home = useHomeCountry();
  const here = useHereCountry();
  const exp = useExperience();
  const { docs } = useBinder();
  const [query, setQuery] = useState('');
  const [country, setCountry] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(PICKED_KEY);
      if (saved && ABROAD_COUNTRIES.includes(saved)) return saved;
    } catch {
      /* none saved */
    }
    return here && here !== home && ABROAD_COUNTRIES.includes(here) ? here : null;
  });

  // Opened for a country (a planned day crossing it): that one.
  useEffect(() => {
    if (open && initial && ABROAD_COUNTRIES.includes(initial)) setCountry(initial);
  }, [open, initial]);

  const choose = (c: string | null) => {
    setCountry(c);
    setQuery('');
    try {
      if (c) localStorage.setItem(PICKED_KEY, c);
    } catch {
      /* this time only */
    }
  };

  const names = useMemo(
    () => ABROAD_COUNTRIES.filter((c) => c !== home).map((c) => ({ c, name: countryName(c, lang), region: abroadRegion(c)! })).sort((a, b) => a.name.localeCompare(b.name, lang)),
    [home, lang],
  );
  const shown = query.trim() ? names.filter((n) => n.name.toLowerCase().includes(query.trim().toLowerCase())) : names;
  const vehicle = exp.primary.id === 'car' ? 'car' : exp.canLean ? 'motorcycle' : null;
  const lines = country ? abroadList(country, home, vehicle, lang) : [];

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg" onPointerDownCapture={touchBinder}>
        <DialogHeader>
          <DialogTitle>{country ? countryName(country, lang) : tr("Going abroad")}</DialogTitle>
        </DialogHeader>

        {!country ? (
          <div className="space-y-3">
            <p className="text-[13px] text-muted-foreground">{tr("Where are you riding? Pick a country to see what to carry and what it asks of visitors.")}</p>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Search countries")} className="pl-9" />
            </div>
            {(['europe', 'world'] as const).map((r) => {
              const list = shown.filter((n) => n.region === r);
              if (!list.length) return null;
              return (
                <div key={r}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-1.5">{r === 'europe' ? tr("Europe") : tr("Further afield")}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {list.map((n) => (
                      <button
                        key={n.c}
                        type="button"
                        onClick={() => choose(n.c)}
                        className="tall-hit h-9 px-3 rounded-[10px] border border-border/60 text-[12.5px] font-semibold hover:border-accent/60"
                      >
                        {n.name}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            <button type="button" onClick={() => choose(null)} className="text-[12.5px] font-semibold text-accent">
              {tr("Another country")}
            </button>
            <ul className="space-y-1.5">
              {lines.map((l, i) => {
                const have = l.doc ? holds(l.doc, owners, docs) : false;
                const Icon = l.doc ? (have ? Check : Circle) : l.todo ? AlertTriangle : Info;
                return (
                  <li key={i} className="flex gap-2.5 rounded-xl bg-card/50 border border-border/40 px-3 py-2.5">
                    <Icon
                      className={cn('w-4 h-4 shrink-0 mt-0.5', have ? 'text-[#4cc38a]' : l.todo ? 'text-[hsl(38_92%_55%)]' : l.doc ? 'text-muted-foreground' : 'text-accent')}
                      strokeWidth={have ? 3 : 2}
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[13px] leading-snug">{l.text}</p>
                      <p className="mt-0.5 text-[11px] text-muted-foreground">
                        {l.doc && (have ? tr("In your Binder") : tr("Not in your Binder yet"))}
                        {l.doc && l.source ? ' · ' : ''}
                        {l.source ? (
                          <a href={l.source} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                            {sourceName(l.source)}
                          </a>
                        ) : (
                          !l.doc && tr("General advice")
                        )}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {tr("From official pages, read on {0}. Rules change: check them before you go.", [new Date(2026, 11, 2).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })])}
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function sourceName(url: string): string {
  if (url.includes('gov.uk')) return 'GOV.UK';
  if (url.includes('europa.eu')) return tr("Your Europe (EU)");
  if (url.includes('travel.gc.ca')) return tr("Government of Canada");
  if (url.includes('austria.info')) return tr("Austrian National Tourist Office");
  return new URL(url).hostname;
}
