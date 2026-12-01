import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { AlertTriangle, BadgeCheck, CalendarPlus, CircleCheck, CircleX, RefreshCw, ScrollText, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PixelLoader } from '@/components/PixelLoader';
import { DemoLockNote } from '@/components/DemoLock';
import { useDemoMode } from '@/lib/demoMode';
import { demoBlocked } from '@/lib/demoGuard';
import { addCalendarItem, getCalendarItems, updateCalendarItem } from '@/features/calendar/lib/calendarStore';
import { kmText, milesText } from '@/lib/units';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import type { Bike } from '../types';
import { checkCountries, daysUntil, forgetCheck, runCheck, useOfficialChecks, type Country, type VehicleRecord } from '../lib/officialChecks';

const NAMES: Record<Country, () => string> = {
  GB: () => tr("United Kingdom"),
  NL: () => tr("Netherlands"),
  NO: () => tr("Norway"),
  IL: () => tr("Israel"),
  US: () => tr("United States"),
};
/** What each country calls its periodic inspection (their own names). */
const INSPECTION: Record<Country, () => string> = {
  GB: () => 'MOT',
  NL: () => 'APK',
  NO: () => 'EU-kontroll',
  IL: () => tr("Vehicle licence"),
  US: () => tr("Inspection"),
};

const dateText = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
function myCountry(): Country | null {
  try {
    const region = new Intl.Locale(navigator.language).region;
    return region && region in NAMES ? (region as Country) : null;
  } catch {
    return null;
  }
}
/** "PETROL" → "Petrol": registers shout. */
const calm = (s: string | null) => (s && s === s.toUpperCase() && /[A-Z]/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase() : s);

/** The registers this vehicle can be looked up in; empty hides the tab. */
export function useCheckCountries(enabled: boolean): Country[] {
  const { enabled: demo } = useDemoMode();
  const { data } = useQuery({ queryKey: ['vehicle-check-countries', demo], queryFn: checkCountries, enabled, staleTime: 6 * 3600_000 });
  return data ?? [];
}

/**
 * The Garage's Checks tab: the vehicle in its country's own register, looked up
 * when the rider asks. Tax and inspection with what's left on each (amber in the
 * last thirty days, red once past) and a tap to put them on the calendar, recalls,
 * the vehicle as the register has it, and past tests with their notes.
 */
export function OfficialChecks({ bike, countries }: { bike: Bike; countries: Country[] }) {
  const check = useOfficialChecks()[bike.id];
  const { enabled: demo } = useDemoMode();
  const [country, setCountry] = useState<Country>(() => check?.country ?? countries.find((c) => c === myCountry()) ?? countries[0]);
  const [plate, setPlate] = useState(check?.plate ?? '');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPlate(check?.plate ?? '');
    if (check) setCountry(check.country);
    // Only as the vehicle shown changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bike.id]);
  const vin = country === 'US';

  const look = async (c: Country, p: string) => {
    if (demoBlocked() || !p.trim() || busy) return;
    setBusy(true);
    const result = await runCheck(bike.id, c, p).catch(() => 'down' as const);
    setBusy(false);
    if (result === 'ok') toast.success(tr("Checked"));
    else if (result === 'not_found') toast.error(tr("The register has no vehicle with that number."));
    else if (result === 'bad_plate') toast.error(c === 'US' ? tr("A VIN is 17 letters and numbers.") : tr("That isn't a number plate from there."));
    else if (result === 'limited') toast.error(tr("That's all the checks for today. Try again tomorrow."));
    else toast.error(tr("The register isn't answering. Try again later."));
  };

  if (!check) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3" data-tip="garage-checks">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-accent-2" />
          <h3 className="text-sm font-semibold">{tr("Official checks")}</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          {tr("Tax, inspections and recalls from your country's own vehicle register. The number goes to the register and nowhere else, and is kept on your phone.")}
        </p>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Country")}>
          {countries.map((c) => (
            <button
              key={c}
              role="radio"
              aria-checked={country === c}
              onClick={() => setCountry(c)}
              className={cn('min-h-11 px-3 rounded-xl border text-xs', country === c ? 'border-accent bg-accent/20 text-accent' : 'border-border text-muted-foreground')}
            >
              {NAMES[c]()}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void look(country, plate);
          }}
        >
          <Input
            value={plate}
            onChange={(e) => setPlate(e.target.value.toUpperCase())}
            placeholder={vin ? 'VIN' : tr("Number plate")}
            aria-label={vin ? 'VIN' : tr("Number plate")}
            maxLength={24}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            disabled={demo || busy}
            className="h-12 font-mono tracking-wider"
          />
          <Button type="submit" className="h-12 rounded-xl shrink-0" disabled={demo || busy || !plate.trim()}>
            {busy ? <PixelLoader className="w-4 h-4" /> : tr("Check")}
          </Button>
        </form>
        {demo && <DemoLockNote />}
      </div>
    );
  }

  const v = check.vehicle;
  const facts: Array<[string, string]> = [];
  const name = [calm(v.make), calm(v.model)].filter(Boolean).join(' ');
  if (v.year) facts.push([tr("Year"), String(v.year)]);
  if (v.engineCc) facts.push([tr("Engine"), `${Math.round(v.engineCc)} cc`]);
  if (v.fuel) facts.push([tr("Fuel"), calm(v.fuel)!]);
  if (v.colour) facts.push([tr("Colour"), calm(v.colour)!]);
  if (v.firstRegistered) facts.push([tr("First registered"), dateText(v.firstRegistered)]);

  return (
    <div className="space-y-3" data-tip="garage-checks">
      <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-lg font-bold tracking-wider">{check.plate}</p>
            {name && <p className="text-sm text-muted-foreground truncate">{name}</p>}
          </div>
          <Button variant="outline" size="icon" className="h-11 w-11 rounded-xl shrink-0" disabled={busy || demo} onClick={() => void look(check.country, check.plate)} aria-label={tr("Check again")}>
            {busy ? <PixelLoader className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />}
          </Button>
        </div>
        {(v.scrapped || v.exported) && (
          <Line bad icon={<AlertTriangle className="w-4 h-4" />} title={v.scrapped ? tr("Marked as scrapped") : tr("Marked for export")} />
        )}
        {v.tax && <Due title={tr("Vehicle tax")} status={v.tax.status} due={v.tax.due} bad={/untaxed|not taxed/i.test(v.tax.status)} bikeName={bike.name} type="tax" />}
        {v.inspection && <Inspection v={v} bikeName={bike.name} />}
        {v.insured != null && <Line bad={!v.insured} icon={v.insured ? <CircleCheck className="w-4 h-4" /> : <CircleX className="w-4 h-4" />} title={v.insured ? tr("Insured") : tr("No insurance on record")} />}
        {v.recalls && <Recalls v={v} />}
      </div>

      {facts.length > 0 && (
        <div className="rounded-2xl border border-border/60 bg-card p-4 grid grid-cols-2 gap-x-4 gap-y-2">
          {facts.map(([k, val]) => (
            <div key={k} className="min-w-0">
              <p className="text-[10px] uppercase tracking-widest text-muted-foreground">{k}</p>
              <p className="text-sm truncate">{val}</p>
            </div>
          ))}
        </div>
      )}

      {v.tests.length > 0 && (
        <div className="rounded-2xl border border-border/60 bg-card p-4 space-y-3">
          <div className="flex items-center gap-2">
            <ScrollText className="w-4 h-4 text-accent-2" />
            <h3 className="text-sm font-semibold">{tr("Past tests")}</h3>
          </div>
          {v.tests.map((t, i) => (
            <div key={`${t.date}-${i}`} className="border-t border-border/40 pt-2 first:border-0 first:pt-0">
              <p className="flex items-center gap-2 text-sm">
                <span className={cn('font-semibold', t.passed ? 'text-emerald-400' : 'text-red-400')}>{t.passed ? tr("Pass") : tr("Fail")}</span>
                <span className="text-muted-foreground">{dateText(t.date)}</span>
                {t.odometer != null && t.unit && <span className="ml-auto font-mono text-xs text-muted-foreground">{t.unit === 'mi' ? milesText(t.odometer) : kmText(t.odometer)}</span>}
              </p>
              {t.notes.map((n, k) => (
                <p key={k} className={cn('text-xs mt-1', n.kind === 'dangerous' || n.kind === 'major' ? 'text-red-300' : 'text-muted-foreground')}>
                  {n.text}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-1">
        <p className="text-[10px] leading-snug text-muted-foreground">
          {tr("From {0}, checked {1}.", [v.source, new Date(check.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })])}{' '}
          {v.country === 'GB' && 'Contains public sector information licensed under the Open Government Licence v3.0.'}
        </p>
        <Button variant="ghost" size="sm" className="text-xs shrink-0" disabled={demo} onClick={() => forgetCheck(bike.id)}>
          {tr("Forget")}
        </Button>
      </div>
    </div>
  );
}

function Line({ icon, title, text, bad, warn, action }: { icon: React.ReactNode; title: string; text?: string; bad?: boolean; warn?: boolean; action?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', bad ? 'bg-red-500/15 text-red-400' : warn ? 'bg-amber-500/15 text-amber-400' : 'bg-emerald-500/15 text-emerald-400')}>{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        {text && <p className={cn('text-xs', bad ? 'text-red-300' : warn ? 'text-amber-300' : 'text-muted-foreground')}>{text}</p>}
      </div>
      {action}
    </div>
  );
}

/** A date that runs out, with what's left and a tap to put it on the calendar. */
function Due({ title, status, due, bad, bikeName, type }: { title: string; status?: string; due: string | null; bad: boolean; bikeName: string; type: 'mot' | 'tax' }) {
  const left = due ? daysUntil(due) : null;
  const past = bad || (left != null && left < 0);
  const soon = !past && left != null && left <= 30;
  const text = due
    ? left! < 0
      ? tr("Ran out on {0}", [dateText(due)])
      : left === 0
        ? tr("Runs out today")
        : left === 1
          ? tr("Runs out tomorrow")
          : soon
            ? tr("{0} days left, until {1}", [left!, dateText(due)])
            : tr("Until {0}", [dateText(due)])
    : status;
  const add = () => {
    if (demoBlocked() || !due) return;
    const label = `${title} · ${bikeName}`;
    // One reminder a vehicle: checked again next year, it moves on rather than doubling up.
    const had = getCalendarItems().find((i) => i.kind === 'reminder' && i.type === type && i.title === label);
    if (had) updateCalendarItem(had.id, { day: due });
    else addCalendarItem({ kind: 'reminder', type, day: due, title: label, yearly: type === 'mot', notify: true });
    toast.success(tr("On your calendar"), { description: dateText(due) });
  };
  return (
    <Line
      bad={past}
      warn={soon}
      icon={past ? <AlertTriangle className="w-4 h-4" /> : <BadgeCheck className="w-4 h-4" />}
      title={status && due ? `${title}: ${status}` : title}
      text={text}
      action={
        due && left! >= 0 ? (
          <Button variant="outline" size="icon" className="h-11 w-11 rounded-xl shrink-0" onClick={add} aria-label={tr("Add to calendar")}>
            <CalendarPlus className="w-4 h-4" />
          </Button>
        ) : undefined
      }
    />
  );
}

function Inspection({ v, bikeName }: { v: VehicleRecord; bikeName: string }) {
  const name = INSPECTION[v.country]();
  const i = v.inspection!;
  if (i.status === 'none' && !i.expires) return <Line icon={<BadgeCheck className="w-4 h-4" />} title={name} text={tr("None on record for this vehicle")} />;
  return <Due title={name} due={i.expires} status={i.expires ? undefined : i.status === 'expired' ? tr("Not valid") : undefined} bad={i.status === 'expired'} bikeName={bikeName} type="mot" />;
}

function Recalls({ v }: { v: VehicleRecord }) {
  const [open, setOpen] = useState(false);
  const r = v.recalls!;
  if (r.open != null) {
    return (
      <Line
        bad={r.open}
        icon={r.open ? <AlertTriangle className="w-4 h-4" /> : <CircleCheck className="w-4 h-4" />}
        title={r.open ? tr("Open recall") : tr("No open recalls")}
        text={r.open ? tr("Ask a dealer for this make: recall work is free.") : undefined}
      />
    );
  }
  if (!r.items.length) return v.country === 'US' ? <Line icon={<CircleCheck className="w-4 h-4" />} title={tr("No recalls listed for this model")} /> : null;
  return (
    <div>
      <button className="w-full text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <Line
          warn
          icon={<AlertTriangle className="w-4 h-4" />}
          title={r.items.length === 1 ? tr("1 recall for this model") : tr("{0} recalls for this model", [r.items.length])}
          text={tr("Whether yours has been fixed isn't published: ask a dealer, with the VIN.")}
        />
      </button>
      {open &&
        r.items.map((x) => (
          <p key={x.id} className="text-xs text-muted-foreground mt-1.5 pl-12">
            {x.title}
            {x.date ? ` · ${dateText(x.date)}` : ''}
          </p>
        ))}
    </div>
  );
}
