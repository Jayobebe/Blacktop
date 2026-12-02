import { PageTips } from '@/features/guide';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { markGarageSeen, useGarageNews } from '@/features/garage/lib/garageNews';
import { dueItems } from '@/features/garage/lib/serviceReminders';
import { cn } from '@/lib/utils';
import { Plus, ChevronLeft, ChevronRight, Trash2, Check, Move, X, BookDown } from 'lucide-react';
import { LogbookCover, LogbookView, LogbookReceiver } from '@/features/logbook';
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
import { useSettings } from '@/features/settings';
import { useExperience } from '@/features/experience';
import { HeaderButton } from '@/components/PageHeader';


import { tr, lowerName, getLanguage } from '@/lib/i18n';
import { Binder, deleteDocPhotos, removeOwner } from '@/features/binder';
import { ManualsCover, ManualsView, deleteStepPhotos, jobDue, jobForItem, jobsFor, kindOf, removeVehicleManuals, type TrackPrefill } from '@/features/manuals';
import { kmText } from '@/lib/units';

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
  const [editOpen, setEditOpen] = useState(false);
  const [name, setName] = useState('');
  const [photos, setPhotos] = useState<BikePhotos | null>(null);
  const [placing, setPlacing] = useState(false);
  const [draftPlacement, setDraftPlacement] = useState<BikePlacement | null>(null);
  // Snapshot of the vehicle whose logbook is open: it stays open (showing the
  // hand-over result) even after a hand-over removes the vehicle.
  const [logbookBike, setLogbookBike] = useState<Bike | null>(null);
  // The Manuals over the whole screen: opened at a job (from a service) or to pick one to track.
  const [manuals, setManuals] = useState<{ job?: string; pick?: boolean } | null>(() => (wantManual ? { job: wantManual } : null));
  const [maintPrefill, setMaintPrefill] = useState<TrackPrefill | null>(null);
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
  const nickLines = useMemo(() => buildNickLines(activeBike, stats, nickCtx), [activeBike, stats, nickKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const idx = activeBikeId ? bikes.findIndex((b) => b.id === activeBikeId) : -1;
  const cycle = (dir: 1 | -1) => {
    if (bikes.length < 2) return;
    const next = (idx + dir + bikes.length) % bikes.length;
    setActiveBike(bikes[next].id);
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

  // The logbook takes over the whole screen while it's open.
  if (logbookBike) {
    const live = bikes.find((b) => b.id === logbookBike.id) ?? logbookBike;
    return <LogbookView bike={live} openAt={openLogbookAt ?? undefined} onBack={() => setLogbookBike(null)} />;
  }

  // So do the Manuals, on whichever vehicle is active (their main contents can switch it).
  if (manuals && activeBike) {
    return (
      <ManualsView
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
        onBack={() => setManuals(null)}
      />
    );
  }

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
        when={!!activeBike && !addOpen}
        tips={[
          { target: '[data-tip="garage-tabs"]', text: tr("Three tabs, each with its book first: Statistics and the logbook, Maintenance and the workshop manual, Inspections and the Binder of documents.") },
          { target: '[data-tip="garage-logbook"]', text: tr("The logbook holds every ride and service for this vehicle. Selling it? The hand-over at the back passes the history to the new owner.") },
        ]}
      />
      <PageTips
        page="garage-checks"
        scroll
        when={showChecks && !addOpen}
        tips={[{ target: '[data-tip="garage-tabs"]', text: tr("The Binder looks your vehicle up in the official register: tax, inspections and recalls, with a tap to put the dates on your calendar.") }]}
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
        <Dialog open={addOpen} onOpenChange={(o) => { setAddOpen(o); if (!o) resetAddForm(); }}>
          <DialogTrigger asChild>
            <HeaderButton active data-tip="garage-add" aria-label={tr("Add vehicle")}>
              <Plus className="w-5 h-5" />
            </HeaderButton>
          </DialogTrigger>
          <DialogContent className="max-w-md max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>{tr("Add a vehicle")}</DialogTitle>
            </DialogHeader>
            {!photos ? (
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


      {bikes.length > 0 && activeBike && (
        <div className="flex items-center justify-between mb-3 px-1">
          <button
            onClick={() => cycle(-1)}
            disabled={bikes.length < 2}
            className="h-8 w-8 rounded-lg flex items-center justify-center disabled:opacity-30 hover:bg-secondary"
            aria-label={tr("Previous vehicle")}
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <div className="text-center min-w-0">
            <p className="font-semibold tracking-tight truncate">{activeBike.name}</p>
            {bikes.length > 1 && (
              <p className="text-[10px] text-muted-foreground/60 mt-0.5">
                {idx + 1} / {bikes.length}
              </p>
            )}
          </div>
          <button
            onClick={() => cycle(1)}
            disabled={bikes.length < 2}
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
        bike={activeBike}
        tip={placing ? null : tip}
        nickLines={nickLines}
        editing={placing}
        onPlacementChange={setDraftPlacement}
      />

      {activeBike && !placing && (
        <div className="mt-2 flex justify-center">
          <Button
            size="sm"
            variant="ghost"
            className="h-8 px-3 text-xs gap-1"
            onClick={() => { setDraftPlacement(activeBike.placement ?? DEFAULT_BIKE_PLACEMENT); setPlacing(true); }}
          >
            <Move className="w-3.5 h-3.5" />{" "}{tr("Adjust placement")}
          </Button>
        </div>
      )}

      {!activeBike ? (
        <div className="flex-1 flex items-center justify-center text-center p-6">
          <div>
            <Button onClick={() => setAddOpen(true)} className="gap-1">
              <Plus className="w-4 h-4" />{" "}{tr("Add a vehicle")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="mt-4 flex-1 min-h-0">
          <Tabs value={tab} onValueChange={setTab} className="w-full">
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
                <LogbookCover vehicleName={activeBike.name} onOpen={() => setLogbookBike(activeBike)} />
                <p className="mt-3 text-center text-[11px] text-muted-foreground">{tr("Tap the logbook to open it")}</p>
              </div>
              <StatsPanel stats={stats} baseOdometerKm={activeBike.baseOdometerKm} />
            </TabsContent>
            <TabsContent value="maint" className="mt-3">
              <div data-tip="garage-manuals" className="mb-6">
                <ManualsCover label={activeBike.name} issue={Math.max(1, bikes.findIndex((b) => b.id === activeBike.id) + 1)} due={manualsDue} onOpen={() => setManuals({})} />
                <p className="mt-3 text-center text-[11px] text-muted-foreground">{tr("Tap the manual to open it")}</p>
              </div>
              <MaintenanceList
                bike={activeBike}
                odometerKm={stats.odometerKm}
                jobFor={(item) => (activeKind ? jobForItem(item, activeKind)?.id : undefined)}
                onOpenJob={(job) => setManuals({ job })}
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
              {showChecks && <OfficialChecks key={activeBike.id} bike={activeBike} countries={countries} />}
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
