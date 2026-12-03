import { useState } from 'react';
import { BadgeCheck, CalendarDays, ExternalLink, Flag, Gauge, KeyRound, Route, ShieldCheck, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { costName, moneyText, partName } from '@/features/garage/lib/ledger';
import { kindInfo } from '@/features/binder/lib/kinds';
import { officialCheckUrl, type PublicSalePack } from '../lib/pack';
import { reportPack, type ReportReason } from '../lib/salePacks';

const INK = '#2b2118';
const PAPER = '#fbf7ee';
const KM_PER_MI = 1.609344;
const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

/** A register's own name, for the official record's line. */
function registerName(country: string): string | null {
  switch (country) {
    case 'GB':
      return tr("GOV.UK's MOT history check");
    case 'NL':
      return tr("RDW's vehicle information");
    case 'NO':
      return tr("Statens vegvesen's vehicle information");
    case 'US':
      return tr("NHTSA's recall check (by VIN)");
    default:
      return null;
  }
}

function Paper({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border-2 border-black/80 shadow-[3px_4px_0_rgba(0,0,0,0.5)] px-4 py-3', className)} style={{ background: PAPER, color: INK }}>
      <h2 className="mb-2 text-[11px] font-black uppercase tracking-[0.18em]" style={{ color: INK }}>
        {title}
      </h2>
      {children}
    </section>
  );
}

function Line({ left, right, sub, tone }: { left: string; right?: string; sub?: string; tone?: 'ok' | 'warn' | 'over' }) {
  return (
    <div className="flex items-baseline gap-3 border-b border-dashed border-black/15 py-1.5 last:border-0">
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug">{left}</p>
        {sub && <p className="text-[11.5px] opacity-70">{sub}</p>}
      </div>
      {right && (
        <span
          className={cn(
            'shrink-0 font-typewriter text-[12px] tabular-nums',
            tone === 'over' && 'text-[#b3261e] font-bold',
            tone === 'warn' && 'text-[#9a6b00] font-bold',
          )}
        >
          {right}
        </span>
      )}
    </div>
  );
}

/**
 * The page a buyer sees: the seller's photos, price and words, the vehicle's
 * official record (where to look it up, the plate when given) apart from what
 * the seller kept in Blacktop, set out on paper. Nothing to sign in to.
 */
export function SalePackView({ id, pack }: { id: string; pack: PublicSalePack }) {
  const d = pack.data;
  const [big, setBig] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const dist = (km: number) =>
    d.unit === 'km' ? tr("{0} km", [Math.round(km).toLocaleString()]) : tr("{0} mi", [Math.round(km / KM_PER_MI).toLocaleString()]);
  const sold = pack.status === 'sold';
  const checkUrl = d.official ? officialCheckUrl(d.official.country) : null;
  const register = d.official ? registerName(d.official.country) : null;
  const facts = [
    d.odometerKm != null && { icon: Gauge, label: tr("Odometer"), value: dist(d.odometerKm) },
    d.ownedSince && { icon: CalendarDays, label: tr("With the seller since"), value: monthYear(d.ownedSince) },
    d.keepers && { icon: Users, label: tr("Keepers in its logbook"), value: String(d.keepers) },
    d.loggedKm != null && d.loggedKm > 0 && { icon: Route, label: tr("Logged in Blacktop"), value: dist(d.loggedKm) },
  ].filter(Boolean) as Array<{ icon: typeof Gauge; label: string; value: string }>;
  const photos = [...(d.picture ? [d.picture] : []), ...d.photos];

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 pb-10">
      {/* The title card */}
      <header className="relative overflow-hidden rounded-2xl border border-white/10 bg-card px-4 py-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent-2">{tr("For sale")}</p>
        <h1 className="mt-1 text-2xl font-black leading-tight text-foreground break-words">{d.title}</h1>
        {(d.makeModel || d.year) && <p className="mt-0.5 text-sm text-muted-foreground">{[d.year, d.makeModel].filter(Boolean).join(' · ')}</p>}
        {d.price && <p className="mt-3 inline-block rounded-xl bg-accent px-3 py-1.5 text-lg font-black text-accent-foreground font-mono">{moneyText(d.price.amount, d.price.currency, d.price.amount % 1 ? 2 : 0)}</p>}
        {sold && (
          <span className="pointer-events-none absolute right-3 top-4 -rotate-12 rounded-md border-4 border-[#e5483b] px-3 py-1 text-2xl font-black tracking-[0.2em] text-[#e5483b]">
            {tr("SOLD")}
          </span>
        )}
      </header>

      {/* Photos */}
      {photos.length > 0 && (
        <div className="flex gap-2 overflow-x-auto snap-x snap-mandatory pb-1" data-no-swipe>
          {photos.map((p, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setBig(p)}
              className={cn('snap-start shrink-0 h-48 rounded-xl overflow-hidden border border-white/10 bg-black/50', i === 0 && d.picture ? 'w-56' : 'w-64')}
            >
              <img src={p} alt="" className={cn('w-full h-full', i === 0 && d.picture ? 'object-contain [image-rendering:pixelated] p-2' : 'object-cover')} />
            </button>
          ))}
        </div>
      )}

      {d.description && (
        <Paper title={tr("From the seller")}>
          <p className="whitespace-pre-line text-[13.5px] leading-relaxed">{d.description}</p>
        </Paper>
      )}

      {facts.length > 0 && (
        <div className="grid grid-cols-2 gap-2">
          {facts.map((f) => (
            <div key={f.label} className="rounded-xl border border-white/10 bg-card px-3 py-2.5">
              <f.icon className="w-4 h-4 text-accent-2" />
              <p className="mt-1 text-[11px] text-muted-foreground leading-tight">{f.label}</p>
              <p className="text-[15px] font-bold font-mono text-foreground">{f.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* The official record: never the seller's to write. */}
      {d.official && (
        <section className="rounded-lg border-2 border-[#1f6f43] bg-[#e7f4ea] px-4 py-3 text-[#123b25] shadow-[3px_4px_0_rgba(0,0,0,0.5)]">
          <h2 className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-[0.18em]">
            <ShieldCheck className="w-4 h-4" /> {tr("Official record")}
          </h2>
          {d.official.plate && (
            <p className="mt-2 inline-flex items-center gap-2 rounded-md border-2 border-black/80 bg-[#ffd43b] px-2.5 py-1 font-mono text-[17px] font-black tracking-[0.12em] text-black">
              <KeyRound className="w-4 h-4" /> {d.official.plate}
            </p>
          )}
          <p className="mt-2 text-[12.5px] leading-snug">
            {tr("Tests, tax, recalls and the recorded mileage come from the register, not from the seller. Look it up there yourself before you buy.")}
          </p>
          {checkUrl && register && (
            <a href={checkUrl} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-bold underline underline-offset-2">
              {register} <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </section>
      )}

      <p className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
        <BadgeCheck className="w-4 h-4 text-accent-2" />
        {tr("Below is what the seller kept in Blacktop. Blacktop hasn't checked it.")}
      </p>

      {d.services && d.services.length > 0 && (
        <Paper title={tr("Service history")}>
          {d.services.map((s, i) => (
            <Line
              key={i}
              left={s.name}
              sub={[s.lastAt ? tr("Last done {0}", [day(s.lastAt)]) : null, s.lastKm != null ? tr("at {0}", [dist(s.lastKm)]) : null].filter(Boolean).join(' ')}
              right={s.tone === 'over' ? tr("Due now") : s.tone === 'warn' ? tr("Due soon") : tr("Up to date")}
              tone={s.tone}
            />
          ))}
        </Paper>
      )}

      {d.jobs && d.jobs.length > 0 && (
        <Paper title={tr("Job records")}>
          {d.jobs.map((j, i) => (
            <Line key={i} left={j.title} sub={day(j.at)} right={dist(j.km)} />
          ))}
        </Paper>
      )}

      {d.parts && d.parts.length > 0 && (
        <Paper title={tr("Parts fitted")}>
          {d.parts.map((p, i) => (
            <Line
              key={i}
              left={p.name || partName(p.kind)}
              sub={p.replacedAt ? tr("{0} · fitted {1}, replaced {2}", [partName(p.kind), day(p.fittedAt), day(p.replacedAt)]) : tr("{0} · fitted {1}", [partName(p.kind), day(p.fittedAt)])}
              right={dist(p.fittedKm)}
            />
          ))}
        </Paper>
      )}

      {d.costs && (
        <Paper title={tr("What it cost the seller")}>
          {d.costs.byCategory.map((c) => (
            <Line key={c.key} left={costName(c.key)} right={moneyText(c.amount, d.costs!.currency, 0)} />
          ))}
          <Line left={tr("Total")} right={moneyText(d.costs.total, d.costs.currency, 0)} />
        </Paper>
      )}

      {d.documents && d.documents.length > 0 && (
        <Paper title={tr("Documents")}>
          {d.documents.map((doc, i) => (
            <Line key={i} left={doc.kind === 'other' ? doc.name : kindInfo(doc.kind, d.official?.country ?? null).name} right={doc.expires ? tr("Until {0}", [day(Date.parse(doc.expires))]) : undefined} />
          ))}
        </Paper>
      )}

      <footer className="space-y-2 pt-2 text-center text-[11.5px] text-muted-foreground">
        <p>
          {tr("Seen {0} times", [pack.views.toLocaleString()])}
          {d.passport && <> · <span className="font-mono">{d.passport}</span></>}
        </p>
        <p>
          <a href="https://blacktoplive.com" className="font-semibold text-foreground underline underline-offset-2">
            {tr("Shared with Blacktop")}
          </a>
        </p>
        <button type="button" onClick={() => setReporting(true)} className="inline-flex items-center gap-1.5 min-h-[44px] px-2 underline underline-offset-2">
          <Flag className="w-3.5 h-3.5" /> {tr("Report this page")}
        </button>
      </footer>

      <Dialog open={!!big} onOpenChange={(o) => !o && setBig(null)}>
        <DialogContent className="max-w-2xl p-2">
          <DialogTitle className="sr-only">{d.title}</DialogTitle>
          {big && <img src={big} alt="" className="w-full max-h-[80dvh] object-contain rounded-lg" />}
        </DialogContent>
      </Dialog>
      <ReportDialog id={id} open={reporting} onClose={() => setReporting(false)} />
    </div>
  );
}

function ReportDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const reasons: Array<[ReportReason, string]> = [
    ['scam', tr("It looks like a scam")],
    ['not_theirs', tr("It isn't theirs to sell")],
    ['wrong', tr("The details are wrong")],
    ['offensive', tr("Something offensive in it")],
    ['other', tr("Something else")],
  ];
  const send = async () => {
    if (!reason) return;
    setBusy(true);
    const ok = await reportPack(id, reason, note);
    setBusy(false);
    if (!ok) {
      toast.error(tr("Couldn't send it. Try again in a moment."));
      return;
    }
    toast.success(tr("Thanks. Blacktop will look at it."));
    setReason(null);
    setNote('');
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Report this page")}</DialogTitle>
          <DialogDescription>{tr("Nothing about you is sent with it.")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2" role="radiogroup">
          {reasons.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={reason === k}
              onClick={() => setReason(k)}
              className={cn('w-full min-h-[44px] rounded-xl border px-3 text-left text-[13px] font-semibold', reason === k ? 'border-accent bg-accent/15' : 'border-border/60')}
            >
              {label}
            </button>
          ))}
          <Textarea rows={3} maxLength={500} placeholder={tr("Anything to add (optional)")} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button className="w-full" disabled={!reason || busy} onClick={() => void send()}>
            {tr("Send report")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
