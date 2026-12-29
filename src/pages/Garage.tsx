import { PageTips } from '@/features/guide';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { markGarageSeen, useGarageNews } from '@/features/garage/lib/garageNews';
import { dueItems } from '@/features/garage/lib/serviceReminders';
import { cn } from '@/lib/utils';
import { Plus, ChevronLeft, ChevronRight, Trash2, Check, Droplets, Move, X, BookDown, ClipboardList, KeyRound } from 'lucide-react';
import { LogbookCover, LogbookView, LogbookReceiver } from '@/features/logbook';
import { BookShell, BOOK_MATERIALS } from '@/components/BookShell';
import { DEFAULT_BIKE_PLACEMENT, BikePlacement } from '@/features/garage/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { BTLogo } from '@/components/BTLogo';
import {
  useGarage,
  useBikeStats,
  GarageDiorama,
  BikePhotoCapture,
  StatsPanel,
  MaintenanceList,
} from '@/features/garage';
import { BikePhotos, type Bike } from '@/features/garage';
import { OfficialChecks } from '@/features/garage/components/OfficialChecks';
import { useCheckCountries } from '@/features/garage/hooks/useCheckCountries';
import { CHECK_WARN_DAYS, checkDateText, checkDates, forgetCheck, useOfficialChecks } from '@/features/garage/lib/officialChecks';
import { buildNickLines } from '@/features/garage/lib/nickLines';
import { toast } from 'sonner';
import { filthName, grimeList, sinceWash, useGrime } from '@/features/garage/hooks/useGrime';
import { forgetWashes, markWashed } from '@/features/garage/lib/washes';
import { useSettings } from '@/features/settings';
import { useExperience } from '@/features/experience';
import { HeaderButton } from '@/components/PageHeader';


import { tr, lowerName, getLanguage } from '@/lib/i18n';
import { Binder, deleteDocPhotos, lockBinder, removeOwner } from '@/features/binder';
import { ManualsCover, ManualsView, deleteStepPhotos, jobDue, jobForItem, jobsFor, kindOf, removeVehicleManuals, type TrackPrefill } from '@/features/manuals';
import { kmText } from '@/lib/units';
import { ViewingCover, ViewingNotes, addViewing, removeViewing, useViewings, MAX_VIEWINGS, type Viewing } from '@/features/viewing';
import { VEHICLES, VEHICLE_ORDER, type VehicleType } from '@/features/experience/lib/vehicles';
import { ledgerCurrency, moneyText, useLedger } from '@/features/garage/lib/ledger';

export default function Garage() {
  const navigate = useNavigate();
  // Opened: what's due now has been seen (Home's Garage button stops glowing).
  const garageNews = useGarageNews();
  useEffect(() => {
    markGarageSeen();
  }, [garageNews]);
  const {
    bikes,
    activeBike,
    activeBikeId,
    setActiveBike,
    addBike,
    updateBike,
    deleteBike,
  } = useGarage();

  // Opened from a service reminder (Blacktop Console): straight to that vehicle's Maintenance tab.
  const [params] = useSearchParams();
  const wantTab = params.get('tab');
  // `checks` is the Binder's old name (links in older reminders); the register check is clipped in at the Binder's front.
  const openTab = wantTab === 'maint' ? 'maint' : wantTab === 'binder' || wantTab === 'checks' ? 'binder' : 'stats';
  const [tab, setTab] = useState(openTab);
  const wantBike = params.get('bike');
  // `manual=<job>`: the Manuals open flicking to that job (the Console's "How to do it").
  const wantManual = params.get('manual');
  useEffect(() => {
    if (wantBike && wantBike !== activeBikeId && bikes.some((b) => b.id === wantBike)) setActiveBike(wantBike);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantBike]);

  const [addOpen, setAddOpen] = useState(false);
  // The Add dialog's second way in: a vehicle the rider is going to look at.
  const [addViewingMode, setAddViewingMode] = useState(false);
  const [viewKind, setViewKind] = useState<VehicleType | null>(null);
  // Viewings sit after the Garage's own vehicles in its carousel, never the active vehicle.
  const viewings = useViewings();
  const [viewingId, setViewingId] = useState<string | null>(() => params.get('viewing'));
  const viewing: Viewing | null = viewings.find((v) => v.id === viewingId) ?? null;
  const [viewingOpen, setViewingOpen] = useState(false);
  const [boughtOpen, setBoughtOpen] = useState(false);
  const currency = ledgerCurrency(useLedger());
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [photos, setPhotos] = useState<BikePhotos | null>(null);
  const [placing, setPlacing] = useState(false);
  const [draftPlacement, setDraftPlacement] = useState<BikePlacement | null>(null);
  // Snapshot of the vehicle whose logbook is open: it stays open (showing the
  // hand-over result) even after a hand-over removes the vehicle.
  const [logbookBike, setLogbookBike] = useState<Bike | null>(null);
  // The Manuals over the whole screen: opened at a job (from a service) or to pick one to track.
  const [manuals, setManuals] = useState<{ job?: string; pick?: boolean; on?: string | null } | null>(() => (wantManual ? { job: wantManual, on: wantBike ?? activeBikeId } : null));
  const [maintPrefill, setMaintPrefill] = useState<TrackPrefill | null>(null);
  // The Manuals follow the vehicle too: opened at one vehicle's job, another opens at its contents.
  useEffect(() => {
    setManuals((m) => (m?.job && m.on && m.on !== activeBikeId ? {} : m));
  }, [activeBikeId]);
  // Opened at a logbook section (the Console's fuel line: `?logbook=ledger&bike=<id>`).
  const openLogbookAt = params.get('logbook');
  useEffect(() => {
    if (!openLogbookAt) return;
    const b = bikes.find((x) => x.id === (wantBike ?? activeBikeId));
    if (b) setLogbookBike(b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openLogbookAt]);
  // The logbook scanner lives outside the Add dialog so closing the dialog
  // doesn't unmount it mid-scan; the dialog's button just opens it.
  const openReceiverRef = useRef<(() => void) | null>(null);

  const stats = useBikeStats(activeBike);
  // The living garage: what its rides have left on it, until it's washed (`?wash=1` from the Console starts one).
  const dirt = useGrime(activeBike, true);
  const [washing, setWashing] = useState(false);
  useEffect(() => setWashing(false), [activeBikeId, viewingId]);
  const wantWash = params.get('wash');
  useEffect(() => {
    if (wantWash && dirt && dirt.level > 0) setWashing(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantWash]);

  const tip = useMemo(() => {
    if (!activeBike) return tr("Add your first vehicle, partner.");
    const over = activeBike.maintenance.find(
      (m) => stats.odometerKm >= m.lastServiceKm + m.intervalKm,
    );
    if (over) return tr("Hey — your {0} is overdue. Knock it out.", [lowerName(over.name)]);
    const due = activeBike.maintenance
      .map((m) => ({ m, dueIn: m.lastServiceKm + m.intervalKm - stats.odometerKm }))
      .filter((x) => x.dueIn > 0 && x.dueIn <= 200)
      .sort((a, b) => a.dueIn - b.dueIn)[0];
    const paper = checkDates([activeBike]).find((d) => d.left <= CHECK_WARN_DAYS);
    if (paper) return tr("{0}. Get it sorted.", [checkDateText(paper)]);
    if (due) return tr("Heads up — {0} due in {1}.", [lowerName(due.m.name), kmText(due.dueIn, settings.distanceUnit)]);
    return null;
  }, [activeBike, stats.odometerKm]);

  const exp = useExperience();
  // The Manuals' side of the active vehicle: its kind, and whether a job in it is due (a flag on the cover).
  const activeKind = activeBike ? kindOf(activeBike, exp.vehicles) : null;
  const manualsDue = useMemo(() => {
    if (!activeBike || !activeKind) return null;
    let worst: 'over' | 'warn' | null = null;
    for (const j of jobsFor(activeKind)) {
      const d = jobDue(j, activeBike.maintenance, stats.odometerKm);
      if (d === 'over') return 'over';
      if (d) worst = d;
    }
    return worst;
  }, [activeBike, activeKind, stats.odometerKm]);
  // Official checks: only once the server has the registers, and for something with plates.
  const countries = useCheckCountries(exp.motorised && !!activeBike);
  const allChecks = useOfficialChecks();
  // A record already looked up shows even when the registers can't be asked (offline).
  const showChecks = exp.motorised && (countries.length > 0 || (!!activeBike && !!allChecks[activeBike.id]));
  const dueChecks = activeBike ? checkDates([activeBike], allChecks).filter((d) => d.left <= CHECK_WARN_DAYS) : [];
  const { settings } = useSettings();
  const nickCtx = {
    vehicle: exp.primary.id,
    speed: settings.speedFocusEnabled,
    lean: exp.canLean && settings.leanAngleEnabled,
    g: settings.gForceEnabled,
    ride: exp.terms.ride,
    rides: exp.terms.rides,
  };
  const nickKey = JSON.stringify(nickCtx);
  const nickLines = useMemo(() => buildNickLines(activeBike, stats, nickCtx, dirt), [activeBike, stats, nickKey, dirt]); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = activeBikeId ? bikes.findIndex((b) => b.id === activeBikeId) : -1;
  // One carousel: the rider's vehicles, then the ones they're going to look at.
  const slots = [...bikes.map((b) => ({ bike: b.id })), ...viewings.map((v) => ({ viewing: v.id }))] as Array<{ bike?: string; viewing?: string }>;
  const slot = viewing ? bikes.length + viewings.indexOf(viewing) : Math.max(0, idx);
  const cycle = (dir: 1 | -1) => {
    if (slots.length < 2) return;
    const next = slots[(slot + dir + slots.length) % slots.length];
    if (next.viewing) setViewingId(next.viewing);
    else {
      setViewingId(null);
      setActiveBike(next.bike!);
    }
  };
  const resetAddViewing = () => {
    setAddViewingMode(false);
    setViewKind(null);
  };
  const startViewing = () => {
    const kind = viewKind ?? exp.vehicles[0] ?? 'motorcycle';
    const v = addViewing(name, kind);
    if (!v) {
      toast.error(tr("Up to {0} viewings at once. Remove one first.", [MAX_VIEWINGS]));
      return;
    }
    setAddOpen(false);
    resetAddForm();
    resetAddViewing();
    setViewingId(v.id);
    setViewingOpen(true);
  };
  /** Bought it, starting its own Blacktop history: a Garage vehicle from the viewing, and the viewing goes. */
  const startFresh = (v: Viewing) => {
    setBoughtOpen(false);
    if (v.photos?.hero) {
      const id = addBike({ name: v.name, photos: v.photos, baseOdometerKm: 0 });
      updateBike(id, { kind: v.kind, placement: v.placement });
      setActiveBike(id);
      toast.success(tr("Vehicle added to the garage"));
    } else {
      setName(v.name);
      setPhotos({} as BikePhotos);
      setAddOpen(true);
    }
    removeViewing(v.id);
    setViewingId(null);
  };

  const resetAddForm = () => {
    setName('');
    setPhotos(null);
  };

  const handleAddSavePhotos = (p: BikePhotos) => {
    setPhotos(p);
  };

  const completeAdd = (readyPhotos = photos) => {
    if (!name.trim() || !readyPhotos?.hero) {
      toast.error(tr("Name and image required"));
      return;
    }
    addBike({
      name: name.trim(),
      photos: readyPhotos,
      baseOdometerKm: 0,
    });
    toast.success(tr("Vehicle added to the garage"));
    setAddOpen(false);
    resetAddForm();
  };

  // Each book opens in place in its tab (BookShell). The logbook belongs to the vehicle it was opened on.
  // An open book follows the vehicle in the Garage; only a logbook whose vehicle was just
  // handed over stays on it, to show the hand-over's result.
  const logbookOpenOn = !logbookBike ? null : bikes.some((b) => b.id === logbookBike.id) ? activeBike : logbookBike;
  const closeLogbook = () => setLogbookBike(null);
  const closeManuals = () => setManuals(null);
  const closeViewing = () => setViewingOpen(false);
  // Changing tab shuts every book (the Binder locks again), so each is opened afresh.
  const switchTab = (t: string) => {
    setTab(t);
    setLogbookBike(null);
    setManuals(null);
    lockBinder();
  };

  return (
    <div className="min-h-dvh flex flex-col p-4 safe-top safe-bottom">
      {/* First-time tips. The logbook only exists once there's a vehicle, and sits further down. */}
      <PageTips
        page="garage"
        scroll
        when={!addOpen}
        tips={[
          {
            target: '[data-tip="garage-add"]',
            text: settings.collectiblesEnabled
              ? tr("Add your vehicle here. Its photo and its stats become your trading card.")
              : tr("Add your vehicle here to keep its mileage and maintenance."),
          },
          { target: '[data-tip="mecha-nick"]', text: tr("Mecha-Nick keeps an eye on your maintenance and tells you what's due.") },
        ]}
      />
      {/* And once there's a vehicle in it (which may be long after the first visit): its own two. They wait for the ones above. */}
      <PageTips
        page="garage-vehicle"
        scroll
        when={!!activeBike && !viewing && !addOpen}
        tips={[
          { target: '[data-tip="garage-tabs"]', text: tr("Three tabs, each with its book first: Statistics and the logbook, Maintenance and the workshop manual, Inspections and the Binder of documents.") },
          { target: '[data-tip="garage-logbook"]', text: tr("The logbook holds every ride and service for this vehicle. Selling it? The hand-over at the back passes the history to the new owner.") },
        ]}
      />
      <PageTips
        page="garage-wash"
        when={!!dirt && dirt.level > 0 && !viewing && !washing && !addOpen}
        tips={[{ target: '[data-tip="garage-wash"]', text: tr("Your vehicle wears its rides: dust, spray, bugs and winter salt. Wash it here, or leave it filthy with pride.") }]}
      />
      <PageTips
        page="garage-viewing"
        when={!!viewing && !viewingOpen && !addOpen}
        tips={[
          { target: '[data-tip="viewing-cover"]', text: tr("Your viewing notes for this one. Take them with you: the record, a walk-round and the questions to ask, on a clipboard.") },
        ]}
      />
      <PageTips
        page="garage-official"
        scroll
        when={showChecks && tab === 'binder' && !!activeBike && !addOpen}
        tips={[{ target: '[data-tip="garage-checks"]', text: tr("Official checks look your vehicle up in its country's register: tax, inspections and recalls, with a tap to put the dates on your calendar.") }]}
      />
      <PageTips
        page="garage-binder"
        when={tab === 'binder' && !!activeBike && !addOpen}
        tips={[
          { target: '[data-tip="binder"]', text: tr("Keep photos of this vehicle's documents here, locked with your alarm pattern. Their dates go on your calendar with reminders.") },
        ]}
      />
      <PageTips
        page="garage-manuals"
        when={tab === 'maint' && !!activeBike && !addOpen}
        tips={[{ target: '[data-tip="garage-manuals"]', text: tr("The workshop manual: jobs you can do yourself, step by step, with your own figures. Finishing one files a job record in the logbook.") }]}
      />
      <LogbookReceiver
        trigger={(open) => {
          openReceiverRef.current = open;
          return null;
        }}
      />
      <header className="flex items-center gap-3 mb-4">
        <HeaderButton onClick={() => navigate('/')} aria-label={tr("Back")}>
          <ChevronLeft className="w-5 h-5 -ml-0.5" strokeWidth={2.25} />
        </HeaderButton>
        <h1 className="flex-1 text-[22px] font-semibold tracking-[-0.025em] leading-tight">{tr("Garage")}</h1>
        <Dialog open={addOpen} onOpenChange={(o) => { setAddOpen(o); if (!o) { resetAddForm(); resetAddViewing(); } }}>
          <DialogTrigger asChild>
            <HeaderButton active data-tip="garage-add" aria-label={tr("Add vehicle")}>
              <Plus className="w-5 h-5" />
            </HeaderButton>
          </DialogTrigger>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{addViewingMode ? tr("Going to look at one") : tr("Add a vehicle")}</DialogTitle>
            </DialogHeader>
            {addViewingMode ? (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">{tr("Viewing notes go with you to the seller: its official record, a walk-round, the paperwork and what it would cost to run.")}</p>
                <div>
                  <label className="text-xs text-muted-foreground">{tr("What is it?")}</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("Make and model")} maxLength={60} />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VEHICLE_ORDER.map((k) => {
                    const on = (viewKind ?? exp.vehicles[0] ?? 'motorcycle') === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setViewKind(k)}
                        className={cn('h-10 rounded-xl border px-3 text-[13px] font-medium', on ? 'bg-accent text-accent-foreground border-accent' : 'border-border text-muted-foreground')}
                      >
                        {VEHICLES[k].label}
                      </button>
                    );
                  })}
                </div>
                <Button onClick={startViewing} disabled={!name.trim()} className="w-full">
                  {tr("Start viewing notes")}
                </Button>
                <Button variant="ghost" className="w-full" onClick={resetAddViewing}>
                  {tr("Back")}
                </Button>
              </div>
            ) : !photos ? (
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-muted-foreground">{tr("Vehicle name *")}</label>
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={tr("My ride")} />
                </div>
                <Button
                  onClick={() => name.trim() && setPhotos({} as BikePhotos)}
                  disabled={!name.trim()}
                  className="w-full"
                >
                  {tr("Continue to image")}
                </Button>
                {/* Taking over someone else's vehicle: pull in its logbook instead */}
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => {
                    setAddOpen(false);
                    resetAddForm();
                    openReceiverRef.current?.();
                  }}
                >
                  <BookDown className="w-4 h-4" />{" "}{tr("Scan new logbook")}
                </Button>
                {/* Not theirs yet: a clipboard for the viewing. */}
                <Button variant="outline" className="w-full gap-2" onClick={() => setAddViewingMode(true)}>
                  <ClipboardList className="w-4 h-4" />{" "}{tr("I'm going to look at one")}
                </Button>
              </div>
            ) : (
              <BikePhotoCapture
                initial={photos as Partial<BikePhotos>}
                onComplete={(p) => {
                  handleAddSavePhotos(p);
                  completeAdd(p);
                }}
                onCancel={() => setPhotos(null)}
              />
            )}
          </DialogContent>
        </Dialog>
      </header>


      {slots.length > 0 && (activeBike || viewing) && (
        <div className="flex items-center justify-between mb-3 px-1">
          <button
            onClick={() => cycle(-1)}
            disabled={slots.length < 2}
            className="h-8 w-8 rounded-lg flex items-center justify-center disabled:opacity-30 hover:bg-secondary"
            aria-label={tr("Previous vehicle")}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0">
            <p className="font-semibold tracking-tight truncate">{viewing ? viewing.name : activeBike?.name}</p>
            {viewing ? (
              <p className="text-[10px] uppercase tracking-widest text-accent-2 mt-0.5">{tr("Viewing")}</p>
            ) : (
              slots.length > 1 && (
                <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                  {slot + 1} / {slots.length}
                </p>
              )
            )}
          </div>
          <button
            onClick={() => cycle(1)}
            disabled={slots.length < 2}
            className="h-8 w-8 rounded-lg flex items-center justify-center disabled:opacity-30 hover:bg-secondary"
            aria-label={tr("Next vehicle")}
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {placing && activeBike && (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3 py-2">
          <p className="text-xs text-foreground/80">{tr("Drag the vehicle & use the slider to resize.")}</p>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-xs gap-1"
              onClick={() => { setPlacing(false); setDraftPlacement(null); }}
            >
              <X className="w-3.5 h-3.5" />{" "}{tr("Cancel")}
            </Button>
            <Button
              size="sm"
              className="h-8 px-2 text-xs gap-1"
              onClick={() => {
                updateBike(activeBike.id, { placement: draftPlacement ?? activeBike.placement ?? DEFAULT_BIKE_PLACEMENT });
                setPlacing(false);
                setDraftPlacement(null);
                toast.success(tr("Placement saved"));
              }}
            >
              <Check className="w-3.5 h-3.5" />{" "}{tr("Confirm")}
            </Button>
          </div>
        </div>
      )}

      <GarageDiorama
        bike={viewing ? ({ id: viewing.id, name: viewing.name, photos: viewing.photos ?? { hero: '' }, placement: viewing.placement } as Bike) : activeBike}
        tag={viewing ? (viewing.price != null ? moneyText(viewing.price, currency, 0) : '?') : undefined}
        tip={placing ? null : viewing ? tr("Have a proper look before you hand over any money.") : tip}
        nickLines={viewing ? undefined : nickLines}
        editing={placing}
        onPlacementChange={setDraftPlacement}
        grime={!viewing && dirt && dirt.level > 0 ? dirt.grime : null}
        washing={washing}
        onStopWashing={() => setWashing(false)}
        onWashed={() => {
          if (activeBike) markWashed(activeBike.id);
          setWashing(false);
          toast.success(tr("Good as new. {0} is clean.", [activeBike?.name ?? '']));
        }}
      />

      {activeBike && !viewing && !placing && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-1">
          {dirt && !washing && activeBike.photos?.hero && (
            <div data-tip="garage-wash" className="flex w-full items-center gap-3 rounded-2xl bg-card px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{filthName(dirt.level)}</p>
                {dirt.level > 0 && dirt.kinds.length > 0 && <p className="text-xs text-muted-foreground">{grimeList(dirt.kinds)}</p>}
                <p className="text-xs text-muted-foreground">{dirt.washedAt ? sinceWash(dirt.rides) : tr("Never washed")}</p>
              </div>
              {dirt.level > 0 && (
                <Button className="h-12 gap-2" onClick={() => setWashing(true)}>
                  <Droplets className="w-4 h-4" />{" "}{tr("Wash")}
                </Button>
              )}
            </div>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-3 text-xs gap-1"
            onClick={() => { setWashing(false); setDraftPlacement(activeBike.placement ?? DEFAULT_BIKE_PLACEMENT); setPlacing(true); }}
          >
            <Move className="w-3.5 h-3.5" />{" "}{tr("Adjust placement")}
          </Button>
        </div>
      )}

      {viewing ? (
        <div className="mt-6 flex-1">
          <div data-tip="viewing-cover">
            <BookShell
              open={viewingOpen}
              title={tr("Viewing notes")}
              subtitle={viewing.name}
              material={BOOK_MATERIALS.clipboard}
              onClose={closeViewing}
              cover={<ViewingCover name={viewing.name} price={viewing.price != null ? moneyText(viewing.price, currency, 0) : undefined} onOpen={() => setViewingOpen(true)} />}
              caption={tr("Tap the clipboard to open it")}
            >
              <ViewingNotes key={viewing.id} viewing={viewing} onBack={closeViewing} />
            </BookShell>
          </div>
          <div className="mt-5 grid grid-cols-2 gap-2">
            <Button variant="outline" className="gap-2" onClick={() => setBoughtOpen(true)}>
              <KeyRound className="w-4 h-4" />{" "}{tr("Bought it")}
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" className="gap-2 text-destructive">
                  <Trash2 className="w-4 h-4" />{" "}{tr("Remove viewing")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Remove the viewing notes for {0}?", [viewing.name])}</AlertDialogTitle>
                  <AlertDialogDescription>{tr("Its notes, photos and calendar entry go. Cannot be undone.")}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => {
                      removeViewing(viewing.id);
                      setViewingId(null);
                      toast.success(tr("Viewing removed"));
                    }}
                  >
                    {tr("Remove")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
          <Dialog open={boughtOpen} onOpenChange={setBoughtOpen}>
            <DialogContent className="max-w-md">
              <DialogHeader>
                <DialogTitle>{tr("Bought it?")}</DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">{tr("If the seller keeps a Blacktop logbook, scan their hand-over to bring its history across. Otherwise start its history in your garage.")}</p>
              <div className="space-y-2">
                <Button
                  variant="outline"
                  className="w-full gap-2"
                  onClick={() => {
                    setBoughtOpen(false);
                    openReceiverRef.current?.();
                  }}
                >
                  <BookDown className="w-4 h-4" />{" "}{tr("Scan their logbook")}
                </Button>
                <Button className="w-full gap-2" onClick={() => startFresh(viewing)}>
                  <Plus className="w-4 h-4" />{" "}{tr("Start it in my garage")}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        </div>
      ) : !activeBike ? (
        <div className="flex-1 flex items-center justify-center text-center p-6">
          <div>
            <Button onClick={() => setAddOpen(true)} className="gap-1">
              <Plus className="w-4 h-4" />{" "}{tr("Add a vehicle")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex-1 min-h-0">
          <Tabs value={tab} onValueChange={switchTab} className="w-full">
            <TabsList data-tip="garage-tabs" className="grid w-full grid-cols-3">
              <TabsTrigger value="stats">{tr("Statistics")}</TabsTrigger>
              {/* Glows while a service is overdue or due soon and the tab isn't open: the way to it from Home's glow. */}
              <TabsTrigger value="maint" className={cn(tab !== 'maint' && dueItems(activeBike.maintenance, stats.odometerKm).length > 0 && 'news-glow')}>
                {tr("Maintenance")}
              </TabsTrigger>
              <TabsTrigger value="binder" className={cn(tab !== 'binder' && dueChecks.length > 0 && 'news-glow')}>
                {tr("Inspections")}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="stats" className="mt-3">
              {/* Each tab's book comes first, its rows of figures after, so the book is never a long scroll away. */}
              <div data-tip="garage-logbook" className="mb-6">
                <BookShell
                  open={!!logbookOpenOn}
                  title={tr("Logbook")}
                  subtitle={activeBike.name}
                  material={BOOK_MATERIALS.logbook}
                  onClose={closeLogbook}
                  fill
                  cover={<LogbookCover vehicleName={activeBike.name} onOpen={() => setLogbookBike(activeBike)} />}
                  caption={tr("Tap the logbook to open it")}
                >
                  {logbookOpenOn && <LogbookView key={logbookOpenOn.id} bike={logbookOpenOn} openAt={openLogbookAt ?? undefined} onBack={closeLogbook} />}
                </BookShell>
              </div>
              <StatsPanel stats={stats} baseOdometerKm={activeBike.baseOdometerKm} />
            </TabsContent>
            <TabsContent value="maint" className="mt-3">
              <div data-tip="garage-manuals" className="mb-6">
                <BookShell
                  open={!!manuals}
                  title={tr("Manuals")}
                  subtitle={activeBike.name}
                  material={BOOK_MATERIALS.manuals}
                  onClose={closeManuals}
                  revealKey={manuals ? `${manuals.job ?? ''}${manuals.pick ? 'pick' : ''}` : undefined}
                  cover={<ManualsCover label={activeBike.name} issue={Math.max(1, bikes.findIndex((b) => b.id === activeBike.id) + 1)} due={manualsDue} onOpen={() => setManuals({})} />}
                  caption={tr("Tap the manual to open it")}
                >
                  {manuals && (
                    <ManualsView
                      key={manuals.job ?? (manuals.pick ? 'pick' : 'open')}
                      bike={activeBike}
                      openJob={manuals.job}
                      onPick={
                        manuals.pick
                          ? (p) => {
                              setMaintPrefill(p);
                              setManuals(null);
                            }
                          : undefined
                      }
                      onBack={closeManuals}
                    />
                  )}
                </BookShell>
              </div>
              <MaintenanceList
                bike={activeBike}
                odometerKm={stats.odometerKm}
                jobFor={(item) => (activeKind ? jobForItem(item, activeKind)?.id : undefined)}
                onOpenJob={(job) => setManuals({ job, on: activeBike.id })}
                onPickFromManual={() => setManuals({ pick: true })}
                prefill={maintPrefill}
                onPrefillTaken={() => setMaintPrefill(null)}
              />
            </TabsContent>
            <TabsContent value="binder" className="mt-3 space-y-4">
              <div data-tip="binder">
                <Binder bike={activeBike} lang={getLanguage()} />
              </div>
              {/* The register's answer, under the book. */}
              {showChecks && (
                <div data-tip="garage-checks">
                  <OfficialChecks key={activeBike.id} bike={activeBike} countries={countries} />
                </div>
              )}
            </TabsContent>
          </Tabs>

          <div className="mt-4 pt-3 border-t border-border/30 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
            <Dialog open={editOpen} onOpenChange={setEditOpen}>
              <DialogTrigger asChild>
                <Button variant="ghost" size="sm" className="text-xs">
                  {tr("Rename / replace image")}
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{tr("Edit vehicle")}</DialogTitle>
                </DialogHeader>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground">{tr("Vehicle name")}</label>
                    <Input
                      defaultValue={activeBike.name}
                      onBlur={(e) => updateBike(activeBike.id, { name: e.target.value })}
                    />
                  </div>
                  <BikePhotoCapture
                    initial={activeBike.photos}
                    onComplete={(p) => {
                      updateBike(activeBike.id, { photos: p });
                      toast.success(tr("Image updated"));
                      setEditOpen(false);
                    }}
                  />
                </div>
              </DialogContent>
            </Dialog>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="ghost" size="sm" className="text-xs text-destructive gap-1">
                  <Trash2 className="w-3.5 h-3.5" />{" "}{tr("Remove vehicle")}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("Remove")}{" "}{activeBike.name}?</AlertDialogTitle>
                  <AlertDialogDescription>
                    {tr("Past rides keep their distance, but stop counting toward this vehicle. Cannot be undone.")}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => {
                      forgetCheck(activeBike.id);
                      forgetWashes(activeBike.id);
                      void deleteDocPhotos(removeOwner(activeBike.id));
                      void deleteStepPhotos(removeVehicleManuals(activeBike.id));
                      deleteBike(activeBike.id);
                      toast.success(tr("Vehicle removed"));
                    }}
                  >
                    {tr("Remove")}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>

        </div>
      )}
    </div>
  );
}
