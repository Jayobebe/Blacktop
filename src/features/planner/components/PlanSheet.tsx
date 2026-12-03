import { useEffect, useMemo, useState } from 'react';
import { BedDouble, Coffee, ExternalLink, Globe2, Phone, Receipt, Share2, Snowflake, Tent, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { BetaPill } from '@/components/BetaPill';
import { PixelLoader } from '@/components/PixelLoader';
import { SlidingPill } from '@/components/SlidingPill';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { haptics } from '@/lib/haptics';
import { kmText, tempText } from '@/lib/units';
import { shareOrigin } from '@/lib/platform';
import { travelTime } from '@/features/map/lib/eta';
import { shareText } from '@/features/map/lib/shareText';
import type { Night, RoutePlan, SavedRoute, SavedRouteEnd } from '@/features/map/lib/savedRoutes';
import { useDailyForecast } from '@/features/calendar/lib/dailyForecast';
import { dayKey, dayStart } from '@/features/calendar/lib/calendarStore';
import { CURRENCIES, getLedger, ledgerCurrency, moneyText } from '@/features/garage/lib/ledger';
import { dateOfDay, planLink, type RouteDay } from '../lib/routeDays';
import { RouteClimbs } from '@/components/RouteClimbs';
import type { RouteProfile } from '@/hooks/useRouteProfile';
import { findStays, stayName, type FoundStay, type StayKind } from '../lib/stays';
import { settle } from '../lib/settle';
import { dayCountries } from '../lib/dayCountries';
import { AbroadSheet } from '@/features/binder/components/AbroadSheet';
import { YOU } from '@/features/binder/lib/binderStore';
import { countryName, winterTyresOn } from '@/features/binder/lib/abroad';
import { useHomeCountry } from '@/lib/riderCountry';
import { useGarage } from '@/features/garage';
import { useExperience } from '@/features/experience';

const lang = () => document.documentElement.lang || undefined;
const field = 'w-full h-12 rounded-xl bg-background/60 border border-border px-3 text-[15px] outline-none focus:ring-2 focus:ring-accent/50';
const BREAKS = [60, 90, 120];

interface Props {
  open: boolean;
  onClose: () => void;
  name: string;
  days: RouteDay[];
  /** The route's heights (hooks/useRouteProfile), shown a day at a time. */
  heights?: RouteProfile | null;
  plan: RoutePlan;
  onPlan: (patch: Partial<RoutePlan>) => void;
  /** A night's stop moved to a place to stay. */
  onStay: (viaIndex: number, stay: Pick<SavedRouteEnd, 'lat' | 'lng' | 'name' | 'address' | 'night'>) => void;
  onNight: (viaIndex: number, night: Night) => void;
  /** Saved, with crews: post it to one. */
  onCrew?: () => void;
  /** The route's line ([lng, lat]), to tell which countries each day crosses. */
  line?: [number, number][] | null;
  /** What the link carries. */
  route: Pick<SavedRoute, 'name' | 'from' | 'via' | 'to' | 'start' | 'distanceMeters' | 'durationSeconds'> | null;
}

/** Plan a route's days, stays, breaks and costs (pages/PlanRoute). */
export function PlanSheet({ open, onClose, name, days, heights, plan, onPlan, onStay, onNight, onCrew, route, line }: Props) {
  // Going abroad: the countries each day crosses, other than home, each opening its list.
  const home = useHomeCountry();
  const { activeBike } = useGarage();
  const exp = useExperience();
  const vehicle = exp.primary.id === 'car' ? 'car' : exp.canLean ? 'motorcycle' : null;
  const [abroad, setAbroad] = useState<string[][]>([]);
  const [abroadOpen, setAbroadOpen] = useState<string | null>(null);
  const metersKey = days.map((d) => d.meters ?? 0).join(',');
  useEffect(() => {
    if (!open || !line || days.some((d) => d.meters == null)) return setAbroad([]);
    let live = true;
    void dayCountries(line, days.map((d) => d.meters ?? 0)).then((c) => live && setAbroad(c)).catch(() => live && setAbroad([]));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, line, metersKey]);
  const [stayDay, setStayDay] = useState<RouteDay | null>(null);
  // Where each day falls on the height profile: the days' road distances, scaled to the profile's own length.
  const daySpan = (n: number): [number, number] | null => {
    if (!heights || days.some((d) => d.meters == null)) return null;
    const total = days.reduce((a, d) => a + (d.meters ?? 0), 0);
    const length = (heights.profile.ele.length - 1) * heights.profile.step;
    if (!total || !length) return null;
    const before = days.slice(0, n).reduce((a, d) => a + (d.meters ?? 0), 0);
    return [(before / total) * length, ((before + (days[n].meters ?? 0)) / total) * length];
  };
  const first = days[0]?.from;
  const forecast = useDailyForecast(first ? { lat: first.lat, lng: first.lng } : null, open && !!first && !!plan.start);

  const share = async () => {
    if (!route) return;
    haptics.tick();
    const how = await shareText(`${name}\n${await planLink(route, shareOrigin())}`);
    if (how === 'copied') toast.success(tr("Link copied"));
  };

  return (
    <Sheet open={open} onOpenChange={(o) => !o && (stayDay ? setStayDay(null) : onClose())}>
      <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{stayDay ? tr("Stay near {0}", [stayDay.to.name]) : tr("Days, stays and costs")}</SheetTitle>
        </SheetHeader>
        {stayDay ? (
          <Stays
            at={stayDay.to}
            onBack={() => setStayDay(null)}
            onPick={(f) => {
              onStay(stayDay.night!, { lat: f.lat, lng: f.lng, name: f.name, address: f.address, night: { phone: f.phone, website: f.website } });
              haptics.success();
              setStayDay(null);
            }}
          />
        ) : (
          <div className="mt-3 space-y-4 pb-2">
            <label className="block">
              <span className="text-xs text-muted-foreground">{days.length > 1 ? tr("First day") : tr("Day")}</span>
              <input type="date" min={dayKey(Date.now())} value={plan.start ?? ''} onChange={(e) => onPlan({ start: e.target.value || undefined })} className={cn(field, 'mt-1')} />
            </label>

            <ol className="space-y-2">
              {days.map((d, n) => {
                const span = daySpan(n);
                const date = plan.start ? dateOfDay(plan.start, n) : null;
                const w = date ? forecast.get(date) : undefined;
                const night = d.night != null ? d.to.night : undefined;
                return (
                  <li key={n} className="rounded-2xl bg-card/60 border border-border/60 p-3">
                    <p className="flex items-center gap-2 text-[10px] uppercase tracking-widest font-semibold">
                      <span className="text-accent">{tr("Day {0}", [n + 1])}</span>
                      {date && <span className="text-muted-foreground">{dayStart(date).toLocaleDateString(lang(), { weekday: 'short', day: 'numeric', month: 'short' })}</span>}
                      {w && <span className="ml-auto text-muted-foreground font-mono normal-case tracking-normal">{w.prob}% · {tempText(w.maxC)}</span>}
                    </p>
                    <p className="mt-1 text-sm font-semibold truncate">{d.from.name} → {d.to.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[d.meters != null ? kmText(d.meters / 1000) : null, d.seconds != null ? travelTime(d.seconds) : null, d.stops ? (d.stops === 1 ? tr("1 stop") : tr("{0} stops", [d.stops])) : null].filter(Boolean).join(' · ')}
                    </p>
                    {(abroad[n] ?? []).some((c) => c !== home) && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(abroad[n] ?? []).filter((c) => c !== home).map((c) => {
                          const winter = !!date && winterTyresOn(c, date, vehicle);
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setAbroadOpen(c)}
                              className="min-h-10 px-3 rounded-xl border border-border/60 bg-background/50 inline-flex items-center gap-1.5 text-xs font-semibold"
                            >
                              <Globe2 className="w-3.5 h-3.5 text-accent-2" />
                              {countryName(c, lang() ?? 'en')}
                              {winter && (
                                <span className="inline-flex items-center gap-1 text-[hsl(200_80%_65%)] font-medium">
                                  <Snowflake className="w-3.5 h-3.5" />
                                  {tr("Winter tyres")}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {heights && span && days.length > 1 && (
                      <div className="mt-2">
                        <RouteClimbs data={heights} from={span[0]} to={span[1]} compact />
                      </div>
                    )}
                    {d.night != null && (
                      <div className="mt-2 space-y-2">
                        <div className="flex flex-wrap gap-2">
                          <Button variant="outline" className="h-11 rounded-xl gap-1.5 text-xs" onClick={() => setStayDay(d)}>
                            <BedDouble className="w-4 h-4 text-accent" /> {tr("Find somewhere to stay")}
                          </Button>
                          {night?.phone && (
                            <a href={`tel:${night.phone.replace(/[^+\d]/g, '')}`} className="min-h-11 px-3 rounded-xl border border-border inline-flex items-center gap-1.5 text-xs">
                              <Phone className="w-4 h-4 text-accent" /> {tr("Call")}
                            </a>
                          )}
                          {night?.website && (
                            <a href={night.website} target="_blank" rel="noreferrer" className="min-h-11 px-3 rounded-xl border border-border inline-flex items-center gap-1.5 text-xs">
                              <ExternalLink className="w-4 h-4 text-accent" /> {tr("Website")}
                            </a>
                          )}
                        </div>
                        <input
                          value={night?.ref ?? ''}
                          maxLength={60}
                          onChange={(e) => onNight(d.night!, { ...night, ref: e.target.value || undefined })}
                          placeholder={tr("Booking reference")}
                          aria-label={tr("Booking reference")}
                          className="w-full h-10 rounded-lg bg-background/50 border border-border/60 px-2.5 text-sm outline-none"
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            {days.length < 2 && <p className="text-xs text-muted-foreground">{tr("Tap the bed on a stop to stay the night there: the route becomes days.")}</p>}

            {/* Breaks: tried out on planned routes first. */}
            <section className="rounded-2xl bg-card/60 border border-border/60 p-3">
              <div className="flex items-center gap-3">
                <Coffee className="w-5 h-5 text-accent-2 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">{tr("Suggest breaks")} <BetaPill className="ml-1" /></span>
                  <span className="block text-xs text-muted-foreground">
                    {plan.start ? tr("On this route's days, after riding this long without a stop of ten minutes. Sooner after five hours' riding in a day.") : tr("Set its day first.")}
                  </span>
                </span>
                <Switch checked={!!plan.breaks} disabled={!plan.start} onCheckedChange={(v) => onPlan({ breaks: v })} aria-label={tr("Suggest breaks")} />
              </div>
              {plan.breaks && plan.start && (
                <div className="relative mt-3 grid grid-cols-3 gap-1 rounded-xl bg-background/50 p-1" role="radiogroup" aria-label={tr("Suggest breaks")}>
                  <SlidingPill className="rounded-lg bg-accent" />
                  {BREAKS.map((m) => (
                    <button key={m} type="button" role="radio" aria-checked={(plan.breakEvery ?? 90) === m} onClick={() => onPlan({ breakEvery: m })} className={cn('relative z-[1] min-h-11 rounded-lg text-sm font-medium', (plan.breakEvery ?? 90) === m ? 'text-accent-foreground' : 'text-muted-foreground')}>
                      {travelTime(m * 60)}
                    </button>
                  ))}
                </div>
              )}
            </section>

            <Costs name={name} plan={plan} onPlan={onPlan} />

            <div className="flex gap-2">
              {onCrew && (
                <Button variant="outline" className="flex-1 h-12 rounded-2xl gap-2" onClick={onCrew}>
                  <Users className="w-4 h-4" /> {tr("Post to crew")}
                </Button>
              )}
              <Button className="flex-1 h-12 rounded-2xl gap-2" disabled={!route} onClick={() => void share()}>
                <Share2 className="w-4 h-4" /> {tr("Send the plan")}
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground/70 text-center">{tr("The plan is all in the link and goes through no server. Names and costs stay on this phone.")}</p>
          </div>
        )}
      </SheetContent>
      <AbroadSheet
        open={!!abroadOpen}
        initial={abroadOpen}
        onClose={() => setAbroadOpen(null)}
        owners={[YOU, ...(activeBike ? [activeBike.id] : [])]}
        lang={lang() ?? 'en'}
      />
    </Sheet>
  );
}

/** Somewhere to stay near the end of a day. */
function Stays({ at, onBack, onPick }: { at: SavedRouteEnd; onBack: () => void; onPick: (f: FoundStay) => void }) {
  const [kind, setKind] = useState<StayKind>('rooms');
  const [found, setFound] = useState<FoundStay[] | null>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    let live = true;
    setBusy(true);
    void findStays(at, kind).then((r) => {
      if (!live) return;
      setFound(r);
      setBusy(false);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at.lat, at.lng, kind]);
  return (
    <>
      <div className="relative mt-3 grid grid-cols-2 gap-1 rounded-xl bg-background/50 p-1" role="radiogroup" aria-label={tr("Find somewhere to stay")}>
        <SlidingPill className="rounded-lg bg-accent" />
        {(['rooms', 'camp'] as StayKind[]).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={cn('relative z-[1] min-h-11 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5', kind === k ? 'text-accent-foreground' : 'text-muted-foreground')}>
            {k === 'rooms' ? <BedDouble className="w-4 h-4" /> : <Tent className="w-4 h-4" />} {k === 'rooms' ? tr("Rooms") : tr("Camping")}
          </button>
        ))}
      </div>
      {busy ? (
        <p className="mt-6 mb-4 flex items-center justify-center text-muted-foreground"><PixelLoader className="w-5 h-5" /></p>
      ) : !found?.length ? (
        <p className="mt-6 mb-4 text-center text-sm text-muted-foreground">{found ? tr("None mapped within {0}.", [kmText(15)]) : tr("Couldn't look just now. Try again in a moment.")}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {found.map((f) => (
            <li key={f.id}>
              <button type="button" className="w-full text-left rounded-xl bg-card/60 border border-border p-3 flex items-center gap-3" onClick={() => onPick(f)}>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate">{f.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">{[stayName(f.kind), f.address].filter(Boolean).join(' · ')}</span>
                </span>
                <span className="text-xs font-mono text-muted-foreground shrink-0">{kmText(f.km)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="outline" className="mt-3 w-full h-12 rounded-2xl gap-2" onClick={onBack}>
        {tr("Back")}
      </Button>
      <p className="mt-2 text-[10px] text-muted-foreground/70 text-center">© OpenStreetMap {tr("contributors")}</p>
    </>
  );
}

/** Who's on it, what's been spent, and the payments that square it. */
function Costs({ name, plan, onPlan }: { name: string; plan: RoutePlan; onPlan: (patch: Partial<RoutePlan>) => void }) {
  const people = useMemo(() => plan.people ?? [], [plan.people]);
  const costs = useMemo(() => plan.costs ?? [], [plan.costs]);
  const currency = plan.currency ?? ledgerCurrency(getLedger());
  const [person, setPerson] = useState('');
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [by, setBy] = useState(0);
  const payments = useMemo(() => settle(people.length, costs), [people, costs]);
  const lines = payments.map((p) => tr("{0} pays {1} {2}", [people[p.from], people[p.to], moneyText(p.amount, currency)]));

  const addPerson = () => {
    const p = person.trim().slice(0, 24);
    if (!p || people.length >= 20) return;
    onPlan({ people: [...people, p] });
    setPerson('');
  };
  const addCost = () => {
    const value = Math.round(Number(amount.replace(',', '.')) * 100) / 100;
    if (!(value > 0) || value > 1e6) return;
    onPlan({ currency, costs: [...costs, { id: crypto.randomUUID(), what: what.trim().slice(0, 40) || tr("Other"), amount: value, by: Math.min(by, people.length - 1), for: [] }] });
    setWhat('');
    setAmount('');
  };

  return (
    <section className="rounded-2xl bg-card/60 border border-border/60 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Receipt className="w-5 h-5 text-accent-2" />
        <p className="text-sm font-medium flex-1">{tr("Who owes who")}</p>
        <select value={currency} aria-label={tr("Currency")} onChange={(e) => onPlan({ currency: e.target.value })} className="h-10 rounded-lg bg-background/60 border border-border px-2 text-xs">
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </div>
      {people.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {people.map((p, i) => (
            <span key={i} className="inline-flex items-center gap-1 rounded-xl bg-background/50 border border-border/60 px-3 min-h-10 text-sm">
              {p}
              {/* Only the last, and only with no money in it: the costs count people by their place. */}
              {i === people.length - 1 && !costs.length && (
                <button type="button" aria-label={tr("Remove")} onClick={() => onPlan({ people: people.slice(0, -1) })} className="glove-hit p-1 text-muted-foreground">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input value={person} onChange={(e) => setPerson(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addPerson()} placeholder={tr("Who's going")} aria-label={tr("Who's going")} className={cn(field, 'flex-1')} />
        <Button variant="outline" className="h-12 rounded-xl" disabled={!person.trim()} onClick={addPerson}>{tr("Add")}</Button>
      </div>
      {people.length > 1 && (
        <>
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <input value={what} onChange={(e) => setWhat(e.target.value)} placeholder={tr("What for")} aria-label={tr("What for")} className={field} />
            <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" aria-label={tr("Amount")} className={cn(field, 'font-mono')} />
          </div>
          <div className="flex gap-2">
            <select value={by} aria-label={tr("Who paid")} onChange={(e) => setBy(Number(e.target.value))} className={cn(field, 'flex-1')}>
              {people.map((p, i) => <option key={i} value={i}>{tr("{0} paid", [p])}</option>)}
            </select>
            <Button className="h-12 rounded-xl" onClick={addCost} disabled={!amount.trim()}>{tr("Add cost")}</Button>
          </div>
          {costs.length > 0 && (
            <ul className="divide-y divide-border/40">
              {costs.map((c) => (
                <li key={c.id} className="py-2 flex items-center gap-2 text-sm">
                  <span className="flex-1 min-w-0 truncate">{c.what} <span className="text-muted-foreground">· {tr("{0} paid", [people[c.by] ?? ''])}</span></span>
                  <span className="font-mono">{moneyText(c.amount, currency)}</span>
                  <button type="button" aria-label={tr("Remove")} onClick={() => onPlan({ costs: costs.filter((x) => x.id !== c.id) })} className="glove-hit p-1 text-muted-foreground">
                    <X className="w-4 h-4" />
                  </button>
                </li>
              ))}
              <li className="py-2 flex items-center text-sm font-semibold">
                <span className="flex-1">{tr("Total")}</span>
                <span className="font-mono">{moneyText(costs.reduce((n, c) => n + c.amount, 0), currency)}</span>
              </li>
            </ul>
          )}
          {lines.length > 0 && (
            <div className="rounded-xl bg-accent/10 border border-accent/40 p-3 space-y-1">
              {lines.map((l, i) => <p key={i} className="text-sm">{l}</p>)}
              <Button variant="outline" size="sm" className="mt-2 w-full h-11 rounded-xl gap-2" onClick={() => void shareText([name, ...lines].join('\n')).then((how) => how === 'copied' && toast.success(tr("Copied")))}>
                <Share2 className="w-4 h-4" /> {tr("Send it to them")}
              </Button>
            </div>
          )}
          <p className="text-[10px] text-muted-foreground/70">{tr("Split evenly.")}</p>
        </>
      )}
    </section>
  );
}
