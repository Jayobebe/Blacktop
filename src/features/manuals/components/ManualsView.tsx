import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Camera, ChevronLeft, ChevronRight, ExternalLink, X } from 'lucide-react';
import { toast } from 'sonner';
import { HeaderButton } from '@/components/PageHeader';
import { PageTips } from '@/features/guide';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';
import { isThermal } from '@/lib/thermal';
import { kmText } from '@/lib/units';
import { paperSound } from '@/lib/appSound';
import { demoBlocked } from '@/lib/demoGuard';
import { isDemoModeActive } from '@/lib/demoMode';
import { imageKind, isAndroid } from '@/lib/fileKind';
import { useHomeCountry } from '@/lib/riderCountry';
import { useExperience, VEHICLES, VEHICLE_ORDER, type VehicleType } from '@/features/experience';
import { useProfile } from '@/features/profile';
import { useGarage, useBikeStats, type Bike } from '@/features/garage';
import { addCost, ledgerCurrency, useLedger } from '@/features/garage/lib/ledger';
import { addLogJob } from '@/features/logbook/lib/logbookStore';
import { jobById, jobsFor, spannerText, type Job } from '../lib/jobs';
import { specLabel, specsFor, type SpecKey } from '../lib/specs';
import { treadLimit } from '../lib/limits';
import { jobDue, kindOf, serviceForJob, trackDefaults, type JobDue, type TrackPrefill } from '../lib/link';
import { pinKey, setPin, setSpec, useManuals } from '../lib/manualsStore';
import { addStepPhoto, deleteStepPhotos, useStepPhotoUrls } from '../lib/manualPhotos';
import { DECAL_BLUE, DECAL_YELLOW, Heading, Highlight, INK, PaperPhoto, Paperclip, RED, Sheet, SpannerKey, Stamp, Typed } from './paper';

type At = { p: 'index' } | { p: 'contents' } | { p: 'specs' } | { p: 'job'; id: string } | { p: 'record'; id: string };

/**
 * The Manuals open: a workshop magazine for the garage. Main contents (every
 * vehicle, its photo paperclipped on), each vehicle's contents, its
 * Specifications page (the rider's own figures) and its jobs, and at the back a
 * blank job record that's typed in, stamped and torn out into the Logbook.
 */
export function ManualsView({ bike, openJob, onPick, onBack }: {
  bike: Bike;
  openJob?: string;
  /** Picking a job to track in Maintenance: job pages offer it instead of finishing the job. */
  onPick?: (p: TrackPrefill) => void;
  onBack: () => void;
}) {
  const { bikes, setActiveBike, updateBike } = useGarage();
  const exp = useExperience();
  const [at, setAt] = useState<At>({ p: 'contents' });
  const [turn, setTurn] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const kind = kindOf(bike, exp.vehicles);
  const odoKm = useBikeStats(bike).odometerKm;
  const [flicking, setFlicking] = useState(false);

  // Opened from a service in the Garage: flick through the pages to its job, a
  // page a beat (straight there under Thermal mode and reduced motion).
  // It opens over the Garage's page, which may be scrolled down to the service tapped.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    if (!openJob || !kind) return;
    const jobs = jobsFor(kind);
    const target = jobs.findIndex((j) => j.id === openJob);
    if (target < 0) return;
    const still = isThermal() || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (still) {
      setAt({ p: 'job', id: openJob });
      return;
    }
    // The pages it passes on the way: the specs, then the jobs before it (five at most, spread out).
    const before = jobs.slice(0, target);
    const step = Math.max(1, Math.ceil(before.length / 5));
    const pages: At[] = [{ p: 'specs' }, ...before.filter((_, i) => i % step === 0).map((j) => ({ p: 'job' as const, id: j.id })), { p: 'job', id: openJob }];
    setFlicking(true);
    const timers = pages.map((pg, i) =>
      window.setTimeout(() => {
        paperSound('page');
        setAt(pg);
        setTurn((t) => t + 1);
        window.scrollTo({ top: 0 });
        if (i === pages.length - 1) {
          haptics.light();
          setFlicking(false);
        }
      }, 180 + i * 110),
    );
    return () => timers.forEach(clearTimeout);
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = (next: At) => {
    haptics.tick();
    paperSound('page');
    setAt(next);
    setTurn((t) => t + 1);
    scroller.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-dvh flex flex-col p-4 safe-top safe-bottom animate-fade-in">
      <header className="flex items-center gap-3 mb-4">
        <HeaderButton onClick={onBack} aria-label={tr("Back to garage")}>
          <ChevronLeft className="w-5 h-5 -ml-0.5" strokeWidth={2.25} />
        </HeaderButton>
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] leading-tight">{tr("Manuals")}</h1>
          <p className="text-[13px] text-muted-foreground truncate">{bike.name}{" "}{tr("· Garage")}</p>
        </div>
      </header>

      <PageTips
        page="manuals"
        tips={[
          { target: '[data-tip="manuals-tab"]', text: tr("The yellow Contents tab is on every page: it takes you back to this vehicle's contents, and from there to every vehicle.") },
          { target: '[data-tip="manuals-specs"]', text: tr("Copy your figures from your handbook into Specifications once: every job then shows yours, highlighted.") },
          { target: '[data-tip="manuals-key"]', text: tr("The spanners say how big a job is: one is easy, two needs tools, three takes time.") },
        ]}
      />

      <div ref={scroller} className="relative mx-auto w-full max-w-lg pt-5">
        {/* The Contents tab, sticking up at the page's top right on every page. */}
        <button
          type="button"
          data-tip="manuals-tab"
          onClick={() => go(at.p === 'contents' ? { p: 'index' } : { p: 'contents' })}
          className="absolute right-4 top-0 z-10 h-8 px-3 rounded-t-md border-2 border-b-0 border-black/80 text-[11px] font-black uppercase tracking-[0.14em] text-black/85 glove-hit"
          style={{ background: DECAL_YELLOW }}
        >
          {at.p === 'contents' ? tr("All vehicles") : tr("Contents")}
        </button>

        {onPick && (
          <p className="mb-3 mr-28 rounded-xl border-2 border-black/80 px-3 py-2 text-[12.5px] font-bold text-black/85" style={{ background: DECAL_YELLOW }}>
            {tr("Pick a job to keep on a schedule in Maintenance.")}
          </p>
        )}
        <div key={turn} className={cn(!isThermal() && (flicking ? 'paper-flick-in' : 'paper-turn-in'), flicking && 'pointer-events-none')}>
          {at.p === 'index' && (
            <MainContents
              bikes={bikes}
              current={bike.id}
              onPick={(id) => {
                setActiveBike(id);
                go({ p: 'contents' });
              }}
            />
          )}
          {at.p === 'contents' && (
            <VehicleContents
              bike={bike}
              kind={kind}
              riderKinds={exp.vehicles}
              onKind={(k) => {
                if (demoBlocked()) return;
                updateBike(bike.id, { kind: k });
              }}
              odoKm={odoKm}
              onSpecs={() => go({ p: 'specs' })}
              onJob={(id) => go({ p: 'job', id })}
            />
          )}
          {at.p === 'specs' && kind && <Specifications bike={bike} kind={kind} />}
          {at.p === 'job' && kind && (() => {
            const job = jobById(at.id);
            return job ? <JobPage bike={bike} kind={kind} job={job} due={jobDue(job, bike.maintenance, odoKm)} onPick={onPick} onSpecs={() => go({ p: 'specs' })} onFinish={() => go({ p: 'record', id: job.id })} /> : null;
          })()}
          {at.p === 'record' && (() => {
            const job = jobById(at.id);
            return job ? <JobRecord bike={bike} job={job} onFiled={() => go({ p: 'contents' })} /> : null;
          })()}
        </div>
      </div>
    </div>
  );
}

/** The first page: every vehicle in the garage, its photo clipped on. */
function MainContents({ bikes, current, onPick }: { bikes: Bike[]; current: string; onPick: (id: string) => void }) {
  return (
    <Sheet seed="manuals-index">
      <Heading>{tr("Contents")}</Heading>
      <p className="text-[12px] mb-4" style={{ color: `${INK}b3` }}>{tr("Every vehicle in your garage has its own pages.")}</p>
      <ul className="divide-y" style={{ borderColor: `${INK}26` }}>
        {bikes.map((b, i) => (
          <li key={b.id}>
            <button type="button" onClick={() => onPick(b.id)} className="w-full flex items-center gap-4 py-3 text-left min-h-[64px]">
              <span className="relative shrink-0 w-[72px] h-[52px]">
                {b.photos.hero ? <PaperPhoto src={b.photos.hero} tilt={i % 2 ? 3 : -3} className="h-full w-full" /> : <span className="block h-full w-full bg-white/70 border border-black/20" />}
                <Paperclip className="-top-4 left-3" />
              </span>
              <span className="flex-1 min-w-0">
                <span className="block text-[15px] font-black leading-tight">{b.name}</span>
                {b.kind && <span className="block text-[12px]" style={{ color: `${INK}99` }}>{VEHICLES[b.kind].label}</span>}
              </span>
              <span className="font-mono text-[12px] font-bold" style={{ color: b.id === current ? DECAL_BLUE : `${INK}80` }}>{tr("No. {0}", [i + 1])}</span>
              <ChevronRight className="w-4 h-4 shrink-0" style={{ color: `${INK}80` }} />
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

/** A vehicle's contents: its Specifications and its jobs, with the spanner key. */
function VehicleContents({ bike, kind, riderKinds, odoKm, onKind, onSpecs, onJob }: {
  bike: Bike; kind: VehicleType | null; riderKinds: VehicleType[]; odoKm: number; onKind: (k: VehicleType) => void; onSpecs: () => void; onJob: (id: string) => void;
}) {
  const manuals = useManuals();
  if (!kind) {
    const order = [...riderKinds, ...VEHICLE_ORDER.filter((k) => !riderKinds.includes(k))];
    return (
      <Sheet seed={`kind-${bike.id}`}>
        <Heading>{bike.name}</Heading>
        <p className="text-[14px] font-bold mb-3">{tr("What is it?")}</p>
        <p className="text-[12px] mb-4" style={{ color: `${INK}b3` }}>{tr("The jobs and figures in its pages follow what kind of vehicle it is.")}</p>
        <div className="grid grid-cols-2 gap-2">
          {order.map((k) => {
            const V = VEHICLES[k];
            return (
              <button key={k} type="button" onClick={() => onKind(k)} className="h-12 rounded-xl border-2 border-black/70 bg-white/60 flex items-center gap-2 px-3 text-[13px] font-bold active:scale-95">
                <V.icon className="w-5 h-5" />
                {V.label}
              </button>
            );
          })}
        </div>
      </Sheet>
    );
  }
  const keys = specsFor(kind);
  const filled = keys.filter((k) => manuals.specs[bike.id]?.[k]).length;
  const jobs = jobsFor(kind);
  return (
    <Sheet seed={`contents-${bike.id}`}>
      <Heading>{bike.name}</Heading>
      <p className="text-[12px] -mt-1 mb-4" style={{ color: `${INK}99` }}>{VEHICLES[kind].label}</p>

      <button type="button" data-tip="manuals-specs" onClick={onSpecs} className="w-full flex items-center gap-3 py-2.5 text-left min-h-[48px] border-b-2" style={{ borderColor: `${INK}33` }}>
        <span className="flex-1 min-w-0">
          <span className="block text-[15px] font-black">{tr("Specifications")}</span>
          <span className="block text-[12px]" style={{ color: `${INK}99` }}>{tr("{0} of {1} filled in", [filled, keys.length])}</span>
        </span>
        <ChevronRight className="w-4 h-4" style={{ color: `${INK}80` }} />
      </button>

      <p className="mt-4 mb-1 text-[11px] font-black uppercase tracking-[0.16em]" style={{ color: DECAL_BLUE }}>{tr("Jobs")}</p>
      <ul>
        {jobs.map((j) => {
          const due = jobDue(j, bike.maintenance, odoKm);
          return (
          <li key={j.id}>
            <button type="button" onClick={() => onJob(j.id)} className="relative w-full flex items-center gap-3 py-2.5 text-left min-h-[48px] border-b border-dotted" style={{ borderColor: `${INK}40` }}>
              {/* A due job is gone over with the highlighter; an overdue one gets a red flag in the margin. */}
              {due === 'over' && <span aria-hidden className="absolute -left-4 top-2 bottom-2 w-1.5 rounded-r-sm" style={{ background: RED }} />}
              <span className="flex-1 min-w-0 text-[14px] font-bold leading-tight">
                {due ? <mark className="rounded-[2px] px-0.5" style={{ background: due === 'over' ? '#f4b4ab' : '#f7e27a', color: INK }}>{j.title}</mark> : j.title}
                {due && <DueMark due={due} className="ml-1.5 align-middle" />}
              </span>
              <SpannerKey n={j.spanners} />
              <span className="w-14 text-right font-mono text-[11px]" style={{ color: `${INK}99` }}>{tr("{0} min", [j.minutes])}</span>
            </button>
          </li>
          );
        })}
      </ul>

      <div data-tip="manuals-key" className="mt-5 rounded-sm border-2 border-black/70 px-3 py-2 space-y-1" style={{ background: `${DECAL_YELLOW}55` }}>
        {([1, 2, 3] as const).map((n) => (
          <p key={n} className="flex items-center gap-2 text-[12px]">
            <SpannerKey n={n} />
            {spannerText(n)}
          </p>
        ))}
      </div>
      <p className="mt-4 text-[11px] italic" style={{ color: `${INK}99` }}>{tr("These are general steps. Where your handbook says otherwise, follow your handbook.")}</p>
    </Sheet>
  );
}

/** The rider's own figures from their handbook, written in and kept. */
function Specifications({ bike, kind }: { bike: Bike; kind: VehicleType }) {
  const manuals = useManuals();
  const vals = manuals.specs[bike.id] ?? {};
  const demo = isDemoModeActive();
  return (
    <Sheet seed={`specs-${bike.id}`}>
      <Heading>{tr("Specifications")}</Heading>
      <p className="text-[12px] mb-4" style={{ color: `${INK}b3` }}>{tr("Your own figures, copied from your handbook. Blacktop never guesses them.")}</p>
      <div className="space-y-3">
        {specsFor(kind).map((k) => (
          <label key={k} className="block">
            <span className="block text-[10.5px] font-black uppercase tracking-[0.12em]" style={{ color: `${INK}b3` }}>{specLabel(k)}</span>
            <input
              key={`${bike.id}-${k}-${vals[k] ?? ''}`}
              defaultValue={vals[k] ?? ''}
              readOnly={demo}
              placeholder={tr("From your handbook")}
              maxLength={80}
              onBlur={(e) => {
                if (demo || e.target.value === (vals[k] ?? '')) return;
                setSpec(bike.id, k, e.target.value);
              }}
              className="mt-0.5 w-full h-11 bg-transparent border-0 border-b-2 border-dotted px-0 font-serif italic text-[16px] outline-none placeholder:not-italic placeholder:font-sans placeholder:text-[13px]"
              style={{ color: '#1f2a5a', borderColor: `${INK}55` }}
            />
          </label>
        ))}
      </div>
    </Sheet>
  );
}

/** One job: its spanners, tools and steps, the rider's figures highlighted, photos clipped to steps. */
function JobPage({ bike, kind, job, due, onPick, onSpecs, onFinish }: {
  bike: Bike; kind: VehicleType; job: Job; due: JobDue; onPick?: (p: TrackPrefill) => void; onSpecs: () => void; onFinish: () => void;
}) {
  const track = onPick ? trackDefaults(job, kind) : null;
  const manuals = useManuals();
  const country = useHomeCountry();
  const vals = manuals.specs[bike.id] ?? {};
  const pinIds = job.steps.map((_, i) => manuals.pins[pinKey(bike.id, job.id, i)]).filter((x): x is string => !!x);
  const urls = useStepPhotoUrls(pinIds);
  const [viewing, setViewing] = useState<string | null>(null);
  const keys = useMemo(() => new Set(specsFor(kind)), [kind]);

  return (
    <Sheet seed={`job-${job.id}`}>
      {due && (
        <div className="absolute right-3 top-12 z-[1]">
          <Stamp text={due === 'over' ? tr("OVERDUE") : tr("DUE SOON")} color={due === 'over' ? RED : '#a86a12'} tilt={8} className="text-[13px]" />
        </div>
      )}
      <Heading>{job.title}</Heading>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] mb-3" style={{ color: `${INK}cc` }}>
        <span className="inline-flex items-center gap-1.5"><SpannerKey n={job.spanners} />{spannerText(job.spanners)}</span>
        <span className="font-mono">{tr("About {0} min", [job.minutes])}</span>
      </div>
      {job.tools.length > 0 && (
        <p className="text-[12px] mb-4"><span className="font-black uppercase tracking-[0.1em] text-[10.5px]">{tr("You'll need")}</span>{" "}{job.tools.join(', ')}</p>
      )}

      <ol className="space-y-4">
        {job.steps.map((st, i) => {
          const key = pinKey(bike.id, job.id, i);
          const pid = manuals.pins[key];
          const url = pid ? urls[pid] : undefined;
          const limit = st.limit ? treadLimit(kind, country) : null;
          return (
            <li key={i} className={cn('relative flex gap-3', st.warn && 'pl-2 border-l-4')} style={st.warn ? { borderColor: RED } : undefined}>
              <span className="shrink-0 w-7 h-7 rounded-md border-2 border-black/80 flex items-center justify-center font-black text-[13px]" style={{ background: st.warn ? RED : DECAL_YELLOW, color: st.warn ? '#fff' : INK }}>
                {st.warn ? <AlertTriangle className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <p className={cn('text-[14px] leading-snug', st.warn && 'font-bold')} style={st.warn ? { color: RED } : undefined}>{st.text}</p>
                {st.spec?.filter((k) => keys.has(k)).map((k) => (
                  <p key={k} className="mt-1 text-[12.5px]">
                    {specLabel(k)}:{" "}
                    {vals[k] ? (
                      <Highlight>{vals[k]}</Highlight>
                    ) : (
                      <button type="button" onClick={onSpecs} className="underline decoration-dotted font-semibold" style={{ color: DECAL_BLUE }}>{tr("not in your Specifications yet")}</button>
                    )}
                  </p>
                ))}
                {st.limit && (kind === 'car' || kind === 'motorcycle') && (
                  <div className="mt-2 rounded-sm border-2 border-black/70 px-2.5 py-2 text-[12px]" style={{ background: '#ffffffaa' }}>
                    <p className="font-black uppercase tracking-[0.1em] text-[10.5px] mb-0.5">{tr("The legal limit where you live")}</p>
                    {limit ? (
                      <>
                        <p>{limit.text}</p>
                        <a href={limit.source.url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 underline text-[11px]" style={{ color: DECAL_BLUE }}>
                          {limit.source.name}<ExternalLink className="w-3 h-3" />
                        </a>
                      </>
                    ) : (
                      <p>{tr("Blacktop has no official figure for where you live: change the tyre before it wears down to its wear bars.")}</p>
                    )}
                  </div>
                )}
                <StepPhoto
                  url={url}
                  onPick={async (file) => {
                    if (demoBlocked()) return;
                    try {
                      const id = await addStepPhoto(file);
                      paperSound('clip');
                      const old = setPin(key, id);
                      if (old) void deleteStepPhotos([old]);
                    } catch {
                      toast.error(tr("That photo couldn't be kept. Is the phone full?"));
                    }
                  }}
                  onRemove={() => {
                    if (demoBlocked()) return;
                    const old = setPin(key, null);
                    if (old) void deleteStepPhotos([old]);
                  }}
                  onView={() => url && setViewing(url)}
                />
              </div>
            </li>
          );
        })}
      </ol>

      <div className="mt-6 pt-3 border-t-2" style={{ borderColor: `${INK}33` }}>
        <p className="text-[10.5px] font-black uppercase tracking-[0.12em] mb-1">{tr("Sources")}</p>
        <ul className="space-y-0.5">
          {job.sources.map((s) => (
            <li key={s.name} className="text-[11.5px]">
              {s.url ? (
                <a href={s.url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1" style={{ color: DECAL_BLUE }}>{s.name}<ExternalLink className="w-3 h-3" /></a>
              ) : s.name}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[11px] italic" style={{ color: `${INK}99` }}>{tr("These are general steps. Where your handbook says otherwise, follow your handbook.")}</p>
      </div>

      {onPick ? (
        track ? (
          <button
            type="button"
            onClick={() => {
              haptics.medium();
              paperSound('clip');
              onPick(track);
            }}
            className="mt-5 w-full h-12 rounded-xl border-2 border-black/85 font-black uppercase tracking-[0.12em] text-[13px] shadow-[3px_4px_0_rgba(0,0,0,0.55)] active:translate-y-0.5 active:shadow-none"
            style={{ background: DECAL_YELLOW, color: INK }}
          >
            {tr("Track this in Maintenance")}
          </button>
        ) : (
          <p className="mt-5 text-center text-[12px] italic" style={{ color: `${INK}b3` }}>{tr("This one isn't done on a schedule: it's here for when you need it.")}</p>
        )
      ) : (
      <button
        type="button"
        onClick={onFinish}
        className="mt-5 w-full h-12 rounded-xl border-2 border-black/85 font-black uppercase tracking-[0.14em] text-[13px] shadow-[3px_4px_0_rgba(0,0,0,0.55)] active:translate-y-0.5 active:shadow-none"
        style={{ background: DECAL_BLUE, color: DECAL_YELLOW }}
      >
        {tr("Finish the job")}
      </button>
      )}

      {viewing && (
        <div className="fixed inset-0 z-[10002] bg-black/90 flex items-center justify-center safe-frame" onClick={() => setViewing(null)} role="dialog" aria-label={tr("Photo")}>
          <img src={viewing} alt="" className="max-h-full max-w-full object-contain" />
          <button type="button" className="absolute top-4 right-4 w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center" aria-label={tr("Close")} onClick={() => setViewing(null)}>
            <X className="w-5 h-5 text-white" />
          </button>
        </div>
      )}
    </Sheet>
  );
}

/** A step's own photo: clipped on by its top edge, or a button to clip one on. */
function StepPhoto({ url, onPick, onRemove, onView }: { url?: string; onPick: (f: File) => void; onRemove: () => void; onView: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="mt-2 flex items-end gap-3">
      {url && (
        <button type="button" onClick={onView} className="relative w-24 h-[68px] shrink-0" aria-label={tr("Photo")}>
          <PaperPhoto src={url} tilt={-3} className="h-full w-full" />
          <Paperclip className="-top-4 left-4" />
        </button>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="h-9 px-2.5 rounded-lg border-2 border-dashed text-[11.5px] font-bold inline-flex items-center gap-1.5 glove-hit"
          style={{ borderColor: `${INK}66`, color: `${INK}cc` }}
        >
          <Camera className="w-3.5 h-3.5" />
          {url ? tr("Change photo") : tr("Clip a photo to this step")}
        </button>
        {url && (
          <button type="button" onClick={onRemove} className="h-9 px-2.5 rounded-lg text-[11.5px] font-bold glove-hit" style={{ color: `${INK}99` }}>
            {tr("Take it off")}
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={isAndroid() ? '*/*' : 'image/*'}
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (!(await imageKind(f))) {
            toast.error(tr("That's not a picture."));
            return;
          }
          onPick(f);
        }}
      />
    </div>
  );
}

/** Types a line in a character at a time, with the keys (at once under Thermal mode and reduced motion). */
function useTyped(lines: string[]): string[] {
  const full = lines.join('\n');
  const instant = isThermal() || (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [n, setN] = useState(instant ? full.length : 0);
  useEffect(() => {
    if (instant) return;
    setN(0);
    let i = 0;
    const id = window.setInterval(() => {
      i += 2;
      if (i % 6 === 0) paperSound('type');
      setN(i);
      if (i >= full.length) window.clearInterval(id);
    }, 28);
    return () => window.clearInterval(id);
  }, [full, instant]);
  return full.slice(0, n).split('\n');
}

/** The blank job record at the back: typed in, stamped, torn out and filed in the Logbook. */
function JobRecord({ bike, job, onFiled }: { bike: Bike; job: Job; onFiled: () => void }) {
  const { updateMaintItem } = useGarage();
  const { profile } = useProfile();
  const stats = useBikeStats(bike);
  const ledger = useLedger();
  const currency = ledgerCurrency(ledger);
  const by = profile.name || tr("You");
  const today = new Date().toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  const lines = [
    `${tr("JOB")}: ${job.title}`,
    `${tr("DATE")}: ${today}`,
    `${tr("VEHICLE")}: ${bike.name}`,
    `${tr("ODOMETER")}: ${kmText(stats.odometerKm)}`,
    `${tr("BY")}: ${by}`,
  ];
  const typed = useTyped(lines);
  const match = serviceForJob(job, bike.maintenance);
  const [counts, setCounts] = useState<string>(match?.id ?? '');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const [phase, setPhase] = useState<'blank' | 'stamped' | 'tearing'>('blank');

  const stamp = () => {
    if (phase !== 'blank' || demoBlocked()) return;
    haptics.medium();
    paperSound('stamp');
    setPhase('stamped');
    window.setTimeout(() => {
      paperSound('tear');
      setPhase('tearing');
      window.setTimeout(() => {
        const amount = Number(cost.replace(',', '.'));
        const paid = Number.isFinite(amount) && amount > 0 ? Math.round(amount * 100) / 100 : undefined;
        addLogJob(bike.id, { title: job.title, km: stats.odometerKm, by, cost: paid, currency: paid ? currency : undefined, note });
        if (counts) updateMaintItem(bike.id, counts, { lastServiceKm: stats.odometerKm, lastServiceAt: Date.now() });
        if (paid) addCost(bike.id, { at: Date.now(), category: 'service', amount: paid, currency, note: job.title });
        toast.success(tr("Filed in the Logbook"));
        onFiled();
      }, isThermal() ? 0 : 700);
    }, isThermal() ? 0 : 450);
  };

  return (
    <div className={cn(phase === 'tearing' && 'paper-tear-out')}>
      {/* The perforation it tears along. */}
      <div className="mx-2 border-t-2 border-dashed" style={{ borderColor: '#ffffff55' }} />
      <Sheet seed={`record-${job.id}`} torn={phase === 'tearing'} dog={false} className="mt-1">
        <div className="flex items-center justify-between mb-3">
          <Typed className="text-[15px] font-bold tracking-[0.18em]">{tr("JOB RECORD")}</Typed>
          <span className="text-[10px] font-black uppercase tracking-[0.14em]" style={{ color: `${INK}80` }}>{tr("Back page")}</span>
        </div>
        <div className="relative min-h-[118px] space-y-0.5">
          {typed.map((l, i) => (
            <Typed key={i} className="text-[14px] leading-snug break-words">{l}</Typed>
          ))}
          {phase !== 'blank' && (
            <div className="absolute right-0 top-2">
              <Stamp text={tr("DONE")} animate className="text-[22px]" />
            </div>
          )}
        </div>

        <div className="mt-4 space-y-3">
          <label className="block">
            <span className="block text-[10.5px] font-black uppercase tracking-[0.12em]" style={{ color: `${INK}b3` }}>{tr("Counts as")}</span>
            <select
              value={counts}
              onChange={(e) => setCounts(e.target.value)}
              className="mt-0.5 w-full h-11 rounded-md border-2 border-black/60 bg-white/70 px-2 text-[14px]"
              style={{ color: INK }}
            >
              <option value="">{tr("No tracked service")}</option>
              {bike.maintenance.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="block text-[10.5px] font-black uppercase tracking-[0.12em]" style={{ color: `${INK}b3` }}>{tr("What it cost ({0}), if anything", [currency])}</span>
            <input
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value.replace(/[^\d.,]/g, '').slice(0, 10))}
              className="mt-0.5 w-full h-11 rounded-md border-2 border-black/60 bg-white/70 px-2 font-typewriter text-[15px]"
              style={{ color: INK }}
            />
          </label>
          <label className="block">
            <span className="block text-[10.5px] font-black uppercase tracking-[0.12em]" style={{ color: `${INK}b3` }}>{tr("Note")}</span>
            <input
              value={note}
              maxLength={280}
              onChange={(e) => setNote(e.target.value)}
              className="mt-0.5 w-full h-11 rounded-md border-2 border-black/60 bg-white/70 px-2 font-typewriter text-[14px]"
              style={{ color: INK }}
            />
          </label>
        </div>

        <button
          type="button"
          onClick={stamp}
          disabled={phase !== 'blank'}
          className="mt-5 w-full h-12 rounded-xl border-2 border-black/85 font-black uppercase tracking-[0.12em] text-[13px] text-white shadow-[3px_4px_0_rgba(0,0,0,0.55)] active:translate-y-0.5 active:shadow-none"
          style={{ background: RED }}
        >
          {tr("Stamp it and file it in the Logbook")}
        </button>
        <p className="mt-2 text-center text-[11px]" style={{ color: `${INK}99` }}>
          {counts ? tr("Its service count starts again from today.") : tr("It goes in the Logbook's service section and on your calendar.")}
        </p>
      </Sheet>
    </div>
  );
}

/** A small due / overdue mark beside a job's name in the contents. */
function DueMark({ due, className }: { due: Exclude<JobDue, null>; className?: string }) {
  return (
    <span
      className={cn('inline-block rounded-sm border-2 px-1 text-[9px] font-black uppercase tracking-[0.1em] rotate-[-4deg]', className)}
      style={{ color: due === 'over' ? RED : '#8a5a0c', borderColor: due === 'over' ? RED : '#a86a12' }}
    >
      {due === 'over' ? tr("Overdue") : tr("Due soon")}
    </span>
  );
}
