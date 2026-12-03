/**
 * Viewing notes: the clipboard taken to a seller's driveway. Pages: the
 * vehicle (what, when, where, photos, notes), its official record where the
 * country has a register (with the mileage line), the walk-round, the
 * paperwork and the running costs, plus Compare when there's more than one.
 * Paper as the Manuals' (art bible §5). Nothing judged or stamped as a verdict:
 * the marks are the rider's own.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Columns3, ExternalLink, MapPin, Navigation, Tag, X } from 'lucide-react';
import { shareOrigin } from '@/lib/platform';
import { toast } from 'sonner';
import { bookToTop } from '@/components/BookShell';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageTips } from '@/features/guide';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';
import { paperSound } from '@/lib/appSound';
import { imageKind, isAndroid } from '@/lib/fileKind';
import { demoBlocked } from '@/lib/demoGuard';
import { useSettings } from '@/features/settings';
import { VEHICLES, VEHICLE_ORDER, type VehicleType } from '@/features/experience/lib/vehicles';
import { BikePhotoCapture } from '@/features/garage/components/BikePhotoCapture';
import { OfficialChecks } from '@/features/garage/components/OfficialChecks';
import { useCheckCountries } from '@/features/garage/hooks/useCheckCountries';
import { useOfficialChecks, type VehicleRecord } from '@/features/garage/lib/officialChecks';
import { ledgerCurrency, moneyText, useLedger, usesGallons } from '@/features/garage/lib/ledger';
import type { Bike } from '@/features/garage/types';
import { useRideHistory } from '@/features/ride/hooks/useRideHistory';
import { searchPlaces, type MapSearchResult } from '@/features/map/lib/placeSearch';
import { requestMapPlace } from '@/features/map/lib/mapConsole';
import { openBlacktopMap } from '@/features/map';
import { useRiderSpot } from '@/features/console/lib/whereRider';
import { DECAL_BLUE, DECAL_YELLOW, Heading, INK, PaperPhoto, Paperclip, RED, Sheet, Stamp } from '@/features/manuals/components/paper';
import type { Source } from '@/features/manuals/lib/jobs';
import { MARKS, MAX_PICS, recordKey, setCheck, setWhen, updateViewing, useViewings, type Mark, type Viewing } from '../lib/viewingStore';
import { addViewingPhoto, deleteViewingPhotos, useViewingPhotoUrls } from '../lib/viewingPhotos';
import { allChecks, paperwork, walkRound } from '../lib/walkround';

type Page = 'vehicle' | 'record' | 'walk' | 'papers' | 'costs' | 'compare';

const MI = 1.609344;
const MARK_COLOR: Record<Mark, string> = { ok: '#2e7d32', worry: '#b7791f', bad: RED };
const markName = (m: Mark) => (m === 'ok' ? tr("OK") : m === 'worry' ? tr("Worry") : tr("Bad"));

export function ViewingNotes({ viewing, onBack }: { viewing: Viewing; onBack: () => void }) {
  const all = useViewings();
  const v = all.find((x) => x.id === viewing.id) ?? viewing;
  const motor = VEHICLES[v.kind].motorised;
  const countries = useCheckCountries(motor);
  const record = useOfficialChecks()[recordKey(v.id)];
  const pages: Page[] = [
    'vehicle',
    ...(motor && (countries.length > 0 || record) ? (['record'] as const) : []),
    'walk',
    'papers',
    ...(motor ? (['costs'] as const) : []),
    ...(all.length > 1 ? (['compare'] as const) : []),
  ];
  const [page, setPage] = useState<Page>('vehicle');
  const [turn, setTurn] = useState(0);
  const go = (p: Page) => {
    haptics.tick();
    paperSound('page');
    setPage(p);
    setTurn((t) => t + 1);
    bookToTop();
  };
  useEffect(() => {
    bookToTop();
  }, []);
  const label: Record<Page, string> = { vehicle: tr("Vehicle"), record: tr("Record"), walk: tr("Walk-round"), papers: tr("Paperwork"), costs: tr("Costs"), compare: tr("Compare") };

  return (
    <div className="flex flex-col pt-1">
      <PageTips
        page="viewing"
        tips={[
          { target: '[data-tip="viewing-tabs"]', text: tr("A page for each part of the viewing: the record, the walk-round, the paperwork and what it would cost you to run.") },
          { target: '[data-tip="viewing-when"]', text: tr("Set the day and place and it goes on your calendar, with a tap to get there.") },
        ]}
      />

      {/* The clipboard's tabs: sticky notes along the top. */}
      <div data-tip="viewing-tabs" className="mb-3 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="tablist">
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={page === p}
            onClick={() => go(p)}
            className={cn('h-10 shrink-0 rounded-t-md border-2 border-b-0 border-black/85 px-3 text-[12px] font-black uppercase tracking-[0.1em] transition-transform', page === p ? 'translate-y-0' : 'translate-y-1 opacity-80')}
            style={{ background: page === p ? DECAL_YELLOW : '#e9dfc4', color: INK }}
          >
            {p === 'compare' && <Columns3 className="mr-1 inline h-3.5 w-3.5 -mt-0.5" />}
            {label[p]}
          </button>
        ))}
      </div>

      <div key={turn} className="paper-flick-in">
        {page === 'vehicle' && <VehiclePage v={v} />}
        {page === 'record' && <RecordPage v={v} countries={countries} record={record?.vehicle} />}
        {page === 'walk' && <WalkPage v={v} record={record?.vehicle} />}
        {page === 'papers' && <PapersPage v={v} />}
        {page === 'costs' && <CostsPage v={v} />}
        {page === 'compare' && <ComparePage all={all} />}
      </div>
    </div>
  );
}

/* ── Shared bits ─────────────────────────────────────────────────────────── */

const field = 'mt-1 w-full h-11 rounded-md border-2 bg-white/70 px-3 text-[15px] outline-none focus:border-black/80';
const fieldStyle = { borderColor: `${INK}40`, color: INK };

function Label({ children }: { children: React.ReactNode }) {
  return <span className="block text-[10.5px] font-black uppercase tracking-[0.12em]" style={{ color: `${INK}b3` }}>{children}</span>;
}

function SourceLine({ source }: { source: Source }) {
  return (
    <p className="mt-4 text-[11.5px]" style={{ color: `${INK}99` }}>
      {tr("Based on")}{' '}
      {source.url ? (
        <a href={source.url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-1" style={{ color: DECAL_BLUE }}>
          {source.name}
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        source.name
      )}
    </p>
  );
}

function PhotoButton({ onPick, label }: { onPick: (f: File) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="h-9 px-2.5 rounded-lg border-2 border-dashed text-[11.5px] font-bold inline-flex items-center gap-1.5 glove-hit"
        style={{ borderColor: `${INK}66`, color: `${INK}cc` }}
      >
        <Camera className="w-3.5 h-3.5" />
        {label}
      </button>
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
    </>
  );
}

async function clip(file: File): Promise<string | null> {
  if (demoBlocked()) return null;
  try {
    const id = await addViewingPhoto(file);
    paperSound('clip');
    return id;
  } catch {
    toast.error(tr("Couldn't keep that photo. Is the phone full?"));
    return null;
  }
}

function PhotoViewer({ url, onClose }: { url: string | null; onClose: () => void }) {
  if (!url) return null;
  return (
    <div className="fixed inset-0 z-[10002] bg-black/90 flex items-center justify-center safe-frame" onClick={onClose} role="dialog" aria-label={tr("Photo")}>
      <img src={url} alt="" className="max-h-full max-w-full object-contain" />
      <button type="button" className="absolute top-4 right-4 w-12 h-12 rounded-2xl bg-white/10 flex items-center justify-center" aria-label={tr("Close")} onClick={onClose}>
        <X className="w-5 h-5 text-white" />
      </button>
    </div>
  );
}

/* ── The vehicle ─────────────────────────────────────────────────────────── */

function VehiclePage({ v }: { v: Viewing }) {
  const ledger = useLedger();
  const currency = ledgerCurrency(ledger);
  const urls = useViewingPhotoUrls(v.pics);
  const [big, setBig] = useState<string | null>(null);
  const [picture, setPicture] = useState(false);
  return (
    <Sheet seed={`viewing-${v.id}`}>
      <Heading>{tr("The vehicle")}</Heading>
      <div className="space-y-3">
        <label className="block">
          <Label>{tr("What it is")}</Label>
          <input className={field} style={fieldStyle} defaultValue={v.name} maxLength={60} onBlur={(e) => e.target.value.trim() && updateViewing(v.id, { name: e.target.value.trim() })} />
        </label>
        <div>
          <Label>{tr("Kind")}</Label>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {VEHICLE_ORDER.map((k: VehicleType) => (
              <button
                key={k}
                type="button"
                aria-pressed={v.kind === k}
                onClick={() => updateViewing(v.id, { kind: k })}
                className="h-9 rounded-lg border-2 px-2.5 text-[12px] font-bold"
                style={{ borderColor: v.kind === k ? INK : `${INK}33`, background: v.kind === k ? DECAL_YELLOW : 'transparent', color: INK }}
              >
                {VEHICLES[k].label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <Label>{tr("Year")}</Label>
            <input className={field} style={fieldStyle} inputMode="numeric" defaultValue={v.year ?? ''} maxLength={4} onBlur={(e) => updateViewing(v.id, { year: e.target.value.trim() || undefined })} />
          </label>
          <label className="block">
            <Label>{tr("Asking price ({0})", [currency])}</Label>
            <input
              className={field}
              style={fieldStyle}
              inputMode="decimal"
              defaultValue={v.price != null ? String(v.price) : ''}
              onBlur={(e) => {
                const n = Number(e.target.value.replace(/[^\d.]/g, ''));
                updateViewing(v.id, { price: e.target.value.trim() && Number.isFinite(n) ? n : undefined });
              }}
            />
          </label>
        </div>
      </div>

      <div data-tip="viewing-when" className="mt-5">
        <Heading>{tr("When and where")}</Heading>
        <WhenWhere v={v} />
      </div>

      <div className="mt-5">
        <Heading>{tr("Photos")}</Heading>
        <div className="flex flex-wrap gap-4 pt-3">
          {v.pics.map((id, i) =>
            urls[id] ? (
              <div key={id} className="relative">
                <button type="button" onClick={() => setBig(urls[id])} className="relative block h-20 w-28" aria-label={tr("Photo")}>
                  <PaperPhoto src={urls[id]} tilt={i % 2 ? 3 : -3} className="h-full w-full" />
                  <Paperclip className="-top-4 left-4" />
                </button>
                <button
                  type="button"
                  className="absolute -right-2 -bottom-2 h-7 w-7 rounded-md border-2 border-black/70 bg-white flex items-center justify-center glove-hit"
                  aria-label={tr("Take it off")}
                  onClick={() => {
                    updateViewing(v.id, { pics: v.pics.filter((p) => p !== id) });
                    void deleteViewingPhotos([id]);
                  }}
                >
                  <X className="h-3.5 w-3.5" style={{ color: INK }} />
                </button>
              </div>
            ) : null,
          )}
        </div>
        {v.pics.length < MAX_PICS && (
          <div className="mt-3">
            <PhotoButton
              label={tr("Clip a photo")}
              onPick={async (f) => {
                const id = await clip(f);
                if (id) updateViewing(v.id, (x) => ({ pics: [...x.pics, id].slice(0, MAX_PICS) }));
              }}
            />
          </div>
        )}
        <button type="button" onClick={() => setPicture(true)} className="mt-3 text-[12.5px] font-bold underline" style={{ color: DECAL_BLUE }}>
          {v.photos?.hero ? tr("Change its picture in the garage") : tr("Put its picture in the garage")}
        </button>
      </div>

      {v.sale && (
        <a
          href={`${shareOrigin()}/sale/${v.sale}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex items-center gap-2 rounded-md border-2 border-dashed px-3 min-h-[44px] text-[12.5px] font-bold"
          style={{ ...fieldStyle, color: DECAL_BLUE }}
        >
          <Tag className="w-4 h-4" /> {tr("The seller's sale pack")}
        </a>
      )}

      <div className="mt-5">
        <Heading>{tr("Notes")}</Heading>
        <textarea
          className="w-full min-h-28 rounded-md border-2 bg-white/70 p-3 font-typewriter text-[14px] outline-none"
          style={fieldStyle}
          maxLength={2000}
          defaultValue={v.notes ?? ''}
          placeholder={tr("What the seller said, questions to ask…")}
          onBlur={(e) => updateViewing(v.id, { notes: e.target.value || undefined })}
        />
      </div>

      <PhotoViewer url={big} onClose={() => setBig(null)} />
      <Dialog open={picture} onOpenChange={setPicture}>
        <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Its picture in the garage")}</DialogTitle>
          </DialogHeader>
          <BikePhotoCapture
            initial={v.photos}
            onComplete={(p) => {
              updateViewing(v.id, { photos: p });
              setPicture(false);
            }}
            onCancel={() => setPicture(false)}
          />
        </DialogContent>
      </Dialog>
    </Sheet>
  );
}

function WhenWhere({ v }: { v: Viewing }) {
  const spot = useRiderSpot(true);
  const spotRef = useRef(spot);
  spotRef.current = spot;
  const [q, setQ] = useState('');
  const [results, setResults] = useState<MapSearchResult[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) {
      setResults([]);
      return;
    }
    const n = ++seq.current;
    const t = window.setTimeout(() => {
      searchPlaces(text, null, spotRef.current ?? null, null)
        .then((r) => n === seq.current && setResults(r.slice(0, 5)))
        .catch(() => n === seq.current && setResults([]));
    }, 350);
    return () => window.clearTimeout(t);
  }, [q]);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label className="block">
          <Label>{tr("Day")}</Label>
          <input type="date" className={field} style={fieldStyle} value={v.day ?? ''} onChange={(e) => setWhen(v.id, { day: e.target.value || undefined })} />
        </label>
        <label className="block">
          <Label>{tr("Time")}</Label>
          <input type="time" className={field} style={fieldStyle} value={v.time ?? ''} disabled={!v.day} onChange={(e) => setWhen(v.id, { time: e.target.value || undefined })} />
        </label>
      </div>
      {v.day && <p className="text-[12px]" style={{ color: `${INK}99` }}>{tr("On your calendar, with a reminder an hour before.")}</p>}
      {v.place ? (
        <div className="flex items-center gap-2 rounded-md border-2 p-2" style={{ borderColor: `${INK}33` }}>
          <MapPin className="h-4 w-4 shrink-0" style={{ color: RED }} />
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{v.place.name}</span>
          <button
            type="button"
            className="h-10 rounded-lg border-2 border-black/85 px-3 text-[12px] font-black inline-flex items-center gap-1.5 shadow-[2px_3px_0_rgba(0,0,0,0.5)]"
            style={{ background: DECAL_BLUE, color: DECAL_YELLOW }}
            onClick={() => {
              openBlacktopMap();
              requestMapPlace({ ...v.place!, style: 'direct' });
            }}
          >
            <Navigation className="h-3.5 w-3.5" />
            {tr("Go there")}
          </button>
          <button type="button" className="h-10 w-10 flex items-center justify-center" aria-label={tr("Remove")} onClick={() => setWhen(v.id, { place: undefined })}>
            <X className="h-4 w-4" style={{ color: `${INK}99` }} />
          </button>
        </div>
      ) : (
        <label className="block">
          <Label>{tr("Where")}</Label>
          <input className={field} style={fieldStyle} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("Search a place or address")} />
          {results.length > 0 && (
            <div className="mt-1 rounded-md border-2 bg-white/80" style={{ borderColor: `${INK}33` }}>
              {results.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="block w-full px-3 py-2 text-left border-b last:border-b-0"
                  style={{ borderColor: `${INK}1a` }}
                  onClick={() => {
                    setWhen(v.id, { place: { lat: r.lat, lng: r.lng, name: r.name, address: r.address } });
                    setQ('');
                    setResults([]);
                  }}
                >
                  <span className="block text-[14px] font-semibold">{r.name}</span>
                  {r.address && <span className="block truncate text-[11.5px]" style={{ color: `${INK}99` }}>{r.address}</span>}
                </button>
              ))}
            </div>
          )}
        </label>
      )}
    </div>
  );
}

/* ── The official record ─────────────────────────────────────────────────── */

function RecordPage({ v, countries, record }: { v: Viewing; countries: string[]; record?: VehicleRecord }) {
  // The Official checks card, clipped in as it is: a pseudo vehicle keyed for this viewing.
  const pseudo = useMemo(() => ({ id: recordKey(v.id), name: v.name }) as Bike, [v.id, v.name]);
  return (
    <Sheet seed={`viewing-record-${v.id}`}>
      <Heading>{tr("The official record")}</Heading>
      <p className="mb-3 text-[13px]" style={{ color: `${INK}cc` }}>
        {tr("The plate, looked up in the official register: tax, tests and the mileage at each one. Nothing here is the seller's word.")}
      </p>
      <div className="relative rounded-xl bg-background p-1 text-foreground shadow-[3px_4px_0_rgba(0,0,0,0.45)]">
        <Paperclip className="-top-4 left-6" />
        <OfficialChecks bike={pseudo} countries={countries as never} initialPlate={v.salePlate} />
      </div>
      {record && <MileageLine record={record} />}
    </Sheet>
  );
}

function MileageLine({ record }: { record: VehicleRecord }) {
  const { settings } = useSettings();
  const km = settings.distanceUnit === 'km';
  const pts = record.tests
    .filter((t) => t.odometer != null)
    .map((t) => ({ date: t.date, km: t.unit === 'mi' ? t.odometer! * MI : t.odometer! }))
    .sort((a, b) => a.date.localeCompare(b.date));
  if (pts.length < 2) return null;
  const show = (k: number) => Math.round(km ? k : k / MI).toLocaleString();
  const day = (d: string) => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const drop = pts.findIndex((p, i) => i > 0 && p.km < pts[i - 1].km - 1);
  const W = 300;
  const H = 120;
  const max = Math.max(...pts.map((p) => p.km));
  const t0 = new Date(pts[0].date).getTime();
  const t1 = new Date(pts[pts.length - 1].date).getTime() || t0 + 1;
  const xy = pts.map((p) => [12 + ((new Date(p.date).getTime() - t0) / Math.max(1, t1 - t0)) * (W - 24), H - 14 - (p.km / (max || 1)) * (H - 30)] as const);
  return (
    <div className="mt-5">
      <Heading>{tr("Mileage at each test")}</Heading>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" aria-label={tr("Mileage at each test")}>
        <line x1="8" y1={H - 14} x2={W - 8} y2={H - 14} stroke={INK} strokeOpacity="0.3" />
        <polyline points={xy.map((p) => p.join(',')).join(' ')} fill="none" stroke={DECAL_BLUE} strokeWidth="2.5" strokeLinejoin="round" />
        {xy.map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="4" fill={drop === i ? RED : DECAL_BLUE} stroke="#fff" strokeWidth="1.5" />
            <text x={x} y={H - 2} textAnchor="middle" fontSize="9" fill={INK} fillOpacity="0.7">{pts[i].date.slice(0, 4)}</text>
          </g>
        ))}
      </svg>
      <div className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px] font-mono">
        {pts.map((p, i) => (
          <span key={i} style={{ color: drop === i ? RED : INK }}>
            {day(p.date)} · {show(p.km)} {km ? 'km' : 'mi'}
          </span>
        ))}
      </div>
      {drop > 0 && (
        <div className="mt-3 flex items-center gap-3">
          <Stamp text={tr("Mileage went down")} className="text-[12px]" />
          <span className="text-[12.5px]" style={{ color: RED }}>{tr("Between {0} and {1}. Ask the seller why.", [pts[drop - 1].date.slice(0, 4), pts[drop].date.slice(0, 4)])}</span>
        </div>
      )}
      <p className="mt-2 text-[11.5px]" style={{ color: `${INK}99` }}>{tr("From the register: {0}", [record.source])}</p>
    </div>
  );
}

/* ── The walk-round ──────────────────────────────────────────────────────── */

function WalkPage({ v, record }: { v: Viewing; record?: VehicleRecord }) {
  const { sections, source } = walkRound(v.kind);
  const photoIds = Object.values(v.checks).map((c) => c.photo).filter((p): p is string => !!p);
  const urls = useViewingPhotoUrls(photoIds);
  const [big, setBig] = useState<string | null>(null);
  // What its last test advised or failed on: look at these first.
  const lastNotes = record?.tests[0]?.notes ?? [];
  const done = allChecks(v.kind).filter((c) => v.checks[c.id]?.mark).length;
  return (
    <Sheet seed={`viewing-walk-${v.id}`}>
      <Heading>{tr("The walk-round")}</Heading>
      <p className="text-[12.5px]" style={{ color: `${INK}99` }}>{tr("{0} of {1} looked at", [done, allChecks(v.kind).length])}</p>
      {lastNotes.length > 0 && (
        <div className="mt-3 rounded-md border-2 p-3" style={{ borderColor: RED, background: '#fdecea' }}>
          <p className="text-[11px] font-black uppercase tracking-[0.12em]" style={{ color: RED }}>{tr("From its last test: look at these first")}</p>
          <ul className="mt-1.5 space-y-1 text-[13px]">
            {lastNotes.slice(0, 6).map((n, i) => (
              <li key={i}>• {n.text}</li>
            ))}
          </ul>
        </div>
      )}
      {sections.map((s) => (
        <div key={s.title} className="mt-5">
          <p className="text-[12px] font-black uppercase tracking-[0.14em] pb-1 border-b-2" style={{ color: DECAL_BLUE, borderColor: DECAL_YELLOW }}>{s.title}</p>
          {s.checks.map((c) => {
            const got = v.checks[c.id] ?? {};
            return (
              <div key={c.id} className="py-3 border-b border-dotted" style={{ borderColor: `${INK}33` }}>
                <p className="text-[15px] font-bold">{c.title}</p>
                <p className="text-[13px] mt-0.5" style={{ color: `${INK}cc` }}>{c.look}</p>
                <div className="mt-2 flex gap-1.5" role="radiogroup" aria-label={c.title}>
                  {MARKS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={got.mark === m}
                      onClick={() => {
                        haptics.tick();
                        if (got.mark !== m) paperSound('stamp');
                        setCheck(v.id, c.id, { mark: got.mark === m ? undefined : m });
                      }}
                      className="h-10 min-w-[64px] rounded-md border-2 px-2 text-[12px] font-black uppercase tracking-[0.1em]"
                      style={{ borderColor: MARK_COLOR[m], color: got.mark === m ? '#fff' : MARK_COLOR[m], background: got.mark === m ? MARK_COLOR[m] : 'transparent' }}
                    >
                      {markName(m)}
                    </button>
                  ))}
                </div>
                {(got.mark === 'worry' || got.mark === 'bad' || got.note || got.photo) && (
                  <div className="mt-2 flex items-start gap-3">
                    <input
                      className="h-10 flex-1 rounded-md border-2 bg-white/70 px-2.5 font-typewriter text-[13.5px] outline-none"
                      style={fieldStyle}
                      maxLength={200}
                      defaultValue={got.note ?? ''}
                      placeholder={tr("What you saw")}
                      onBlur={(e) => setCheck(v.id, c.id, { note: e.target.value || undefined })}
                    />
                    {got.photo && urls[got.photo] ? (
                      <button type="button" onClick={() => setBig(urls[got.photo!])} className="relative h-12 w-16 shrink-0" aria-label={tr("Photo")}>
                        <PaperPhoto src={urls[got.photo]} tilt={3} className="h-full w-full" />
                        <Paperclip className="-top-4 left-3" />
                      </button>
                    ) : (
                      <PhotoButton
                        label={tr("Photo")}
                        onPick={async (f) => {
                          const id = await clip(f);
                          if (id) setCheck(v.id, c.id, { photo: id });
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <SourceLine source={source} />
      <PhotoViewer url={big} onClose={() => setBig(null)} />
    </Sheet>
  );
}

/* ── The paperwork ───────────────────────────────────────────────────────── */

function PapersPage({ v }: { v: Viewing }) {
  const { checks, source } = paperwork(v.kind);
  return (
    <Sheet seed={`viewing-papers-${v.id}`}>
      <Heading>{tr("Paperwork")}</Heading>
      {checks.map((c) => {
        const on = !!v.papers[c.id];
        return (
          <button
            key={c.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            onClick={() => {
              haptics.tick();
              updateViewing(v.id, (x) => ({ papers: { ...x.papers, [c.id]: !on } }));
            }}
            className="flex w-full items-start gap-3 py-3 text-left border-b border-dotted"
            style={{ borderColor: `${INK}33` }}
          >
            <span className="mt-0.5 relative h-6 w-6 shrink-0 border-2 bg-white" style={{ borderColor: INK }}>
              {on && <Check className="absolute -left-0.5 -top-1 h-6 w-6" strokeWidth={3.5} style={{ color: '#1d3a8a' }} />}
            </span>
            <span className="min-w-0">
              <span className="block text-[15px] font-bold">{c.title}</span>
              <span className="block text-[13px] mt-0.5" style={{ color: `${INK}cc` }}>{c.look}</span>
            </span>
          </button>
        );
      })}
      {source && <SourceLine source={source} />}
    </Sheet>
  );
}

/* ── Running costs ───────────────────────────────────────────────────────── */

/** A year of running it at the rider's own riding, from what they've typed. Null where a figure is missing. */
function yearCost(v: Viewing, yearMi: number, km: boolean): { energy: number | null; total: number | null } {
  let energy: number | null = null;
  if (v.economy && v.unitPrice && yearMi > 0) {
    const dist = km ? yearMi * MI : yearMi;
    if (v.power === 'electric') energy = (dist / v.economy) * v.unitPrice;
    else if (km) {
      const litres = (dist * v.economy) / 100;
      energy = (usesGallons() ? litres / 3.785411784 : litres) * v.unitPrice;
    } else {
      const gallons = yearMi / v.economy;
      energy = usesGallons() ? gallons * v.unitPrice : gallons * 4.54609 * v.unitPrice;
    }
  }
  const total = energy != null && v.insurance != null ? energy + v.insurance : energy ?? v.insurance ?? null;
  return { energy, total };
}

function useYearMiles(): number {
  const { rides } = useRideHistory();
  return useMemo(() => {
    const from = Date.now() - 365 * 864e5;
    return rides.reduce((n, r) => (new Date(r.startedAt).getTime() >= from ? n + (r.distance || 0) : n), 0);
  }, [rides]);
}

function CostsPage({ v }: { v: Viewing }) {
  const { settings } = useSettings();
  const km = settings.distanceUnit === 'km';
  const currency = ledgerCurrency(useLedger());
  const yearMi = useYearMiles();
  const electric = v.power === 'electric';
  const { energy, total } = yearCost(v, yearMi, km);
  const num = (s: string) => {
    const n = Number(s.replace(',', '.').replace(/[^\d.]/g, ''));
    return s.trim() && Number.isFinite(n) && n > 0 ? n : undefined;
  };
  const economyLabel = electric ? (km ? tr("Kilometres per kWh") : tr("Miles per kWh")) : km ? tr("Litres per 100 km") : tr("Miles per gallon");
  const priceLabel = electric ? tr("Price a kWh ({0})", [currency]) : usesGallons() ? tr("Price a gallon ({0})", [currency]) : tr("Price a litre ({0})", [currency]);
  return (
    <Sheet seed={`viewing-costs-${v.id}`}>
      <Heading>{tr("Running costs")}</Heading>
      <p className="text-[13px]" style={{ color: `${INK}cc` }}>
        {yearMi > 0
          ? tr("At your riding: about {0} a year, from your rides with Blacktop.", [`${Math.round(km ? yearMi * MI : yearMi).toLocaleString()} ${km ? 'km' : 'mi'}`])
          : tr("Ride with Blacktop for a while and your distance a year fills in here.")}
      </p>
      <div className="mt-3 flex gap-1.5">
        {(['fuel', 'electric'] as const).map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={(v.power ?? 'fuel') === p}
            onClick={() => updateViewing(v.id, { power: p, economy: undefined, unitPrice: undefined })}
            className="h-9 rounded-lg border-2 px-3 text-[12px] font-bold"
            style={{ borderColor: (v.power ?? 'fuel') === p ? INK : `${INK}33`, background: (v.power ?? 'fuel') === p ? DECAL_YELLOW : 'transparent', color: INK }}
          >
            {p === 'fuel' ? tr("Fuel") : tr("Electric")}
          </button>
        ))}
      </div>
      <div key={v.power ?? 'fuel'} className="mt-3 grid grid-cols-2 gap-3">
        <label className="block">
          <Label>{economyLabel}</Label>
          <input className={field} style={fieldStyle} inputMode="decimal" defaultValue={v.economy ?? ''} onBlur={(e) => updateViewing(v.id, { economy: num(e.target.value) })} />
        </label>
        <label className="block">
          <Label>{priceLabel}</Label>
          <input className={field} style={fieldStyle} inputMode="decimal" defaultValue={v.unitPrice ?? ''} onBlur={(e) => updateViewing(v.id, { unitPrice: num(e.target.value) })} />
        </label>
        <label className="col-span-2 block">
          <Label>{tr("Insurance quote, a year ({0})", [currency])}</Label>
          <input className={field} style={fieldStyle} inputMode="decimal" defaultValue={v.insurance ?? ''} onBlur={(e) => updateViewing(v.id, { insurance: num(e.target.value) })} />
        </label>
      </div>
      <div className="mt-4 rounded-md border-2 p-3 font-typewriter text-[14px]" style={{ borderColor: `${INK}55` }}>
        <div className="flex justify-between">
          <span>{electric ? tr("Charging a year") : tr("Fuel a year")}</span>
          <span>{energy != null ? moneyText(energy, currency, 0) : '--'}</span>
        </div>
        <div className="flex justify-between">
          <span>{tr("Insurance")}</span>
          <span>{v.insurance != null ? moneyText(v.insurance, currency, 0) : '--'}</span>
        </div>
        <div className="mt-1 pt-1 border-t-2 border-dashed flex justify-between font-bold" style={{ borderColor: `${INK}55` }}>
          <span>{tr("A year in all")}</span>
          <span>{total != null ? moneyText(total, currency, 0) : '--'}</span>
        </div>
      </div>
      <p className="mt-3 text-[11.5px]" style={{ color: `${INK}99` }}>{tr("Worked out only from the figures you type: nothing is guessed. Its handbook or the seller can give its economy.")}</p>
    </Sheet>
  );
}

/* ── Compare ─────────────────────────────────────────────────────────────── */

function ComparePage({ all }: { all: Viewing[] }) {
  const { settings } = useSettings();
  const km = settings.distanceUnit === 'km';
  const currency = ledgerCurrency(useLedger());
  const records = useOfficialChecks();
  const yearMi = useYearMiles();
  const rows: Array<{ label: string; cell: (v: Viewing) => React.ReactNode }> = [
    { label: tr("Asking price"), cell: (v) => (v.price != null ? moneyText(v.price, currency, 0) : '--') },
    { label: tr("Year"), cell: (v) => v.year || '--' },
    {
      label: tr("Last recorded mileage"),
      cell: (v) => {
        const t = records[recordKey(v.id)]?.vehicle.tests.find((x) => x.odometer != null);
        if (!t) return '--';
        const k = t.unit === 'mi' ? t.odometer! * MI : t.odometer!;
        return `${Math.round(km ? k : k / MI).toLocaleString()} ${km ? 'km' : 'mi'}`;
      },
    },
    { label: tr("Bad"), cell: (v) => <span style={{ color: RED }}>{Object.values(v.checks).filter((c) => c.mark === 'bad').length}</span> },
    { label: tr("Worry"), cell: (v) => <span style={{ color: MARK_COLOR.worry }}>{Object.values(v.checks).filter((c) => c.mark === 'worry').length}</span> },
    { label: tr("Paperwork"), cell: (v) => `${paperwork(v.kind).checks.filter((c) => v.papers[c.id]).length}/${paperwork(v.kind).checks.length}` },
    {
      label: tr("A year in all"),
      cell: (v) => {
        const t = yearCost(v, yearMi, km).total;
        return t != null ? moneyText(t, currency, 0) : '--';
      },
    },
  ];
  return (
    <Sheet seed="viewing-compare">
      <Heading>{tr("Compare")}</Heading>
      <div className="overflow-x-auto -mx-1">
        <table className="w-full min-w-[320px] text-[13px]">
          <thead>
            <tr>
              <th />
              {all.slice(0, 3).map((v) => (
                <th key={v.id} className="px-1 pb-2 text-left align-bottom font-black text-[12.5px] leading-tight">{v.name}</th>
              ))}
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((r) => (
              <tr key={r.label} className="border-t border-dotted" style={{ borderColor: `${INK}33` }}>
                <td className="py-2 pr-2 font-sans text-[11px] font-black uppercase tracking-[0.08em]" style={{ color: `${INK}b3` }}>{r.label}</td>
                {all.slice(0, 3).map((v) => (
                  <td key={v.id} className="px-1 py-2">{r.cell(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {all.length > 3 && <p className="mt-2 text-[11.5px]" style={{ color: `${INK}99` }}>{tr("The first three side by side.")}</p>}
    </Sheet>
  );
}
