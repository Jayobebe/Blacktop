import { useEffect, useState } from 'react';
import { Plus, Wrench, Check, Trash2, BookOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Bike, type MaintItem, DEFAULT_MAINT_TEMPLATES, CAR_MAINT_TEMPLATES, CYCLE_MAINT_TEMPLATES, SCOOTER_MAINT_TEMPLATES } from '../types';
import { useExperience } from '@/features/experience';
import { dueItems, serviceStatus } from '../lib/serviceReminders';
import { useGarage } from '../hooks/useGarage';
import { useSettings } from '@/features/settings';
import { getDistanceLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { demoBlocked } from '@/lib/demoGuard';

/** A service picked from the Manuals, waiting in the add form. */
export interface MaintPrefill {
  name: string;
  intervalKm: number;
  months?: number;
  job: string;
}

interface Props {
  bike: Bike;
  odometerKm: number;
  /** The Manuals job a tracked service opens, if it has one. */
  jobFor?: (item: MaintItem) => string | undefined;
  onOpenJob?: (jobId: string) => void;
  /** Opens the Manuals to pick a job to track. */
  onPickFromManual?: () => void;
  prefill?: MaintPrefill | null;
  onPrefillTaken?: () => void;
}

const KM_TO_MI = 0.621371;
const MI_TO_KM = 1.60934;

export function MaintenanceList({ bike, odometerKm, jobFor, onOpenJob, onPickFromManual, prefill, onPrefillTaken }: Props) {
  const { addMaintItem, updateMaintItem, deleteMaintItem } = useGarage();
  const { settings } = useSettings();
  const { vehicles } = useExperience();
  // Presets for every vehicle type the rider uses, main vehicle first, de-duplicated by name.
  const templates = vehicles
    .flatMap((v) =>
      v === 'car' ? CAR_MAINT_TEMPLATES
      : v === 'bicycle' || v === 'ebike' ? CYCLE_MAINT_TEMPLATES
      : v === 'escooter' ? SCOOTER_MAINT_TEMPLATES
      : DEFAULT_MAINT_TEMPLATES
    )
    .filter((t, i, all) => all.findIndex((o) => o.name === t.name) === i);
  const partExample = vehicles[0] === 'car' ? tr("Timing belt") : vehicles[0] === 'escooter' ? tr("Stem clamp") : tr("Chain");
  const isMiles = settings.distanceUnit === 'miles';
  const unitLabel = getDistanceLabel(settings.distanceUnit);

  const toDisplay = (km: number) => (isMiles ? km * KM_TO_MI : km);
  const toKm = (display: number) => (isMiles ? display * MI_TO_KM : display);
  const fmt = (km: number) => {
    const v = toDisplay(km);
    return v < 10 ? v.toFixed(1) : Math.round(v).toString();
  };

  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  // interval stored in the user's display unit while editing
  const [interval, setInterval] = useState<number>(Math.round(toDisplay(5000)));
  const [months, setMonths] = useState<number>(0);
  const [pickedJob, setPickedJob] = useState<string | undefined>(undefined);

  // Back from the Manuals with a job picked: the form opens filled in with it.
  useEffect(() => {
    if (!prefill) return;
    setName(prefill.name);
    setInterval(Math.round(toDisplay(prefill.intervalKm)));
    setMonths(prefill.months ?? 0);
    setPickedJob(prefill.job);
    setOpen(true);
    onPrefillTaken?.();
    // toDisplay only changes with the units.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const presetClick = (tplName: string, km: number) => {
    setName(tplName);
    setInterval(Math.round(toDisplay(km)));
    setPickedJob(undefined);
  };

  const submit = () => {
    if (!name.trim() || !interval) return;
    if (demoBlocked()) return;
    addMaintItem(bike.id, {
      name: name.trim(),
      intervalKm: toKm(interval),
      lastServiceKm: odometerKm,
      intervalMonths: months > 0 ? months : undefined,
      lastServiceAt: Date.now(),
      job: pickedJob,
    });
    setPickedJob(undefined);
    setName('');
    setInterval(Math.round(toDisplay(5000)));
    setMonths(0);
    setOpen(false);
  };

  const due = dueItems(bike.maintenance, odometerKm);

  return (
    <div className="space-y-2">
      {due.length > 0 && (
        <div
          className={cn(
            'flex items-start gap-2 rounded-xl border px-3 py-2',
            due[0].status.tone === 'over'
              ? 'border-destructive/40 bg-destructive/10'
              : 'border-warning/40 bg-warning/10',
          )}
        >
          <Wrench className={cn('w-4 h-4 mt-0.5 flex-shrink-0', due[0].status.tone === 'over' ? 'text-destructive' : 'text-warning')} />
          <p className="text-xs">
            <span className="font-semibold">
              {due.length === 1 ? `${due[0].item.name} ` : tr("{0} services ", [due.length])}
            </span>
            {due[0].status.tone === 'over' ? 'overdue' : tr("due soon")}
            <span className="text-muted-foreground"> · {due.map((d) => d.item.name).slice(0, 3).join(', ')}</span>
          </p>
        </div>
      )}
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">{tr("Maintenance")}</h3>
        <Dialog
          open={open}
          onOpenChange={(o) => {
            setOpen(o);
            if (!o) setPickedJob(undefined);
          }}
        >
          <DialogTrigger asChild>
            <Button size="sm" variant="outline" className="gap-1 h-8 text-xs">
              <Plus className="w-3.5 h-3.5" />{" "}{tr("Add")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{tr("Add maintenance item")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-3">
              {/* Two ways to add one: pick a job from the workshop manual (linked to it), or write your own. */}
              {onPickFromManual && (
                <Button
                  variant="outline"
                  className="w-full h-12 rounded-2xl gap-2"
                  onClick={() => {
                    setOpen(false);
                    onPickFromManual();
                  }}
                >
                  <BookOpen className="w-4 h-4" />
                  {tr("Pick from the manual")}
                </Button>
              )}
              {pickedJob && (
                <p className="flex items-center gap-1.5 text-xs text-accent">
                  <BookOpen className="w-3.5 h-3.5" />
                  {tr("Linked to its page in the manual")}
                </p>
              )}
              {onPickFromManual && !pickedJob && <p className="text-[11px] uppercase tracking-widest text-muted-foreground">{tr("Or your own")}</p>}
              <div className="flex flex-wrap gap-1.5">
                {templates.map((t) => (
                  <button
                    key={t.name}
                    type="button"
                    onClick={() => presetClick(t.name, t.intervalKm)}
                    className="pill hover:bg-accent/10 hover:border-accent/30"
                  >
                    {t.name}
                  </button>
                ))}
              </div>
              <Input
                placeholder={tr("Part name (e.g. {0})", [partExample])}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <div>
                <label className="text-xs text-muted-foreground">{tr("Service interval (")}{unitLabel})</label>
                <Input
                  type="number"
                  min={isMiles ? 30 : 50}
                  step={isMiles ? 50 : 50}
                  value={interval}
                  onChange={(e) => setInterval(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="text-xs text-muted-foreground">
                  {tr("Or every … months (optional — whichever comes first)")}
                </label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={months || ''}
                  placeholder={tr("e.g. 12")}
                  onChange={(e) => setMonths(Math.max(0, Number(e.target.value)))}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {tr("Starts counting from your current odometer (")}{fmt(odometerKm)} {unitLabel}).
              </p>
              <p className="text-xs text-muted-foreground">
                {tr("The figures are a starting point: use the ones in your handbook, as every vehicle has its own.")}
              </p>
              <Button onClick={submit} disabled={!name.trim() || !interval} className="w-full">
                {tr("Add item")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {bike.maintenance.length === 0 ? (
        <div className="bg-card/40 border border-dashed border-border/40 rounded-2xl p-6 text-center text-sm text-muted-foreground">
          <Wrench className="w-5 h-5 mx-auto mb-2 opacity-60" />
          {tr("No parts tracked yet. Add chain, oil, tyres…")}
        </div>
      ) : (
        <ul className="space-y-2">
          {bike.maintenance.map((item) => {
            const { dueInKm, dueInDays, pct, tone, reason } = serviceStatus(item, odometerKm);
            const job = onOpenJob ? jobFor?.(item) : undefined;
            return (
              <li key={item.id} className={cn('bg-card/60 border border-border/30 rounded-2xl p-3', tone !== 'ok' && 'news-glow')}>
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={cn('min-w-0 flex-1', job && 'cursor-pointer pressable')}
                    role={job ? 'button' : undefined}
                    tabIndex={job ? 0 : undefined}
                    aria-label={job ? tr("Open {0} in the manual", [item.name]) : undefined}
                    onClick={job ? () => onOpenJob!(job) : undefined}
                    onKeyDown={job ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onOpenJob!(job)) : undefined}
                  >
                    <p className="font-semibold truncate flex items-center gap-1.5">
                      <span className="truncate">{item.name}</span>
                      {job && <BookOpen className="w-3.5 h-3.5 shrink-0 text-accent-2" aria-hidden />}
                    </p>
                    <p className={cn(
                      'text-xs',
                      tone === 'ok' && 'text-muted-foreground',
                      tone === 'warn' && 'text-warning',
                      tone === 'over' && 'text-destructive',
                    )}>
                      {reason === 'time' && dueInDays !== null
                        ? dueInDays > 0
                          ? tr("Due in {0} day{1}", [dueInDays, dueInDays === 1 ? '' : 's'])
                          : tr("Overdue by {0} day{1}", [-dueInDays, dueInDays === -1 ? '' : 's'])
                        : dueInKm > 0
                          ? tr("Due in {0} {1}", [fmt(dueInKm), unitLabel])
                          : tr("Overdue by {0} {1}", [fmt(-dueInKm), unitLabel])}
                      <span className="text-muted-foreground">
                        {' '}{tr("· every")}{" "}{fmt(item.intervalKm)} {unitLabel}
                        {item.intervalMonths ? ` / ${item.intervalMonths} mo` : ''}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 px-2 text-xs gap-1"
                      onClick={() => {
                        if (demoBlocked()) return;
                        updateMaintItem(bike.id, item.id, {
                          lastServiceKm: odometerKm,
                          lastServiceAt: Date.now(),
                        });
                      }}
                    >
                      <Check className="w-3.5 h-3.5" />{" "}{tr("Serviced")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                      onClick={() => {
                        if (demoBlocked()) return;
                        deleteMaintItem(bike.id, item.id);
                      }}
                      aria-label={tr("Delete part")}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
                <div className="mt-2 h-1.5 rounded-full bg-secondary overflow-hidden">
                  <div
                    className={cn(
                      'h-full transition-all',
                      tone === 'ok' && 'bg-accent',
                      tone === 'warn' && 'bg-warning',
                      tone === 'over' && 'bg-destructive',
                    )}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
