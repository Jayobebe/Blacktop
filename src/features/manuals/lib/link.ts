import { currentUnits } from '@/lib/units';
/**
 * Where the Manuals meet the Garage's maintenance list. A tracked service is
 * known by the preset it was added from (its name, as the presets name it); a
 * job resets the services it is and covers the ones it helps with. One link
 * drives all three: tapping a service opens its job, a job wears its services'
 * due / overdue, and finishing it offers to restart the count.
 */
import {
  CAR_MAINT_TEMPLATES, CYCLE_MAINT_TEMPLATES, DEFAULT_MAINT_TEMPLATES, SCOOTER_MAINT_TEMPLATES, type MaintItem, type MaintPartKey,
} from '@/features/garage/types';
import { serviceStatus } from '@/features/garage/lib/serviceReminders';
import type { VehicleType } from '@/features/experience/lib/vehicles';
import { isDemoModeActive } from '@/lib/demoMode';
import type { Bike } from '@/features/garage/types';
import { jobById, jobsFor, type Job } from './jobs';

export type JobDue = 'over' | 'warn' | null;

/** The preset a tracked service came from, by its name. */
export function itemKey(item: MaintItem): MaintPartKey | undefined {
  const name = item.name.trim().toLowerCase();
  for (const t of [...DEFAULT_MAINT_TEMPLATES, ...CAR_MAINT_TEMPLATES, ...CYCLE_MAINT_TEMPLATES, ...SCOOTER_MAINT_TEMPLATES]) {
    if (t.name.toLowerCase() === name) return t.key;
  }
  return undefined;
}

const touches = (job: Job, key: MaintPartKey) => !!(job.resets?.includes(key) || job.covers?.includes(key));

/** The job for a tracked service: the one that is it first, else one that helps with it. */
export function jobForItem(item: MaintItem, kind: VehicleType): Job | undefined {
  const linked = item.job ? jobById(item.job) : undefined;
  if (linked && linked.kinds.includes(kind)) return linked;
  const key = itemKey(item);
  if (!key) return undefined;
  const jobs = jobsFor(kind);
  return jobs.find((j) => j.resets?.includes(key)) ?? jobs.find((j) => touches(j, key));
}

/** The service finishing a job counts as (the "Counts as" choice it starts on). */
export function serviceForJob(job: Job, items: MaintItem[]): MaintItem | undefined {
  const linked = items.find((i) => i.job === job.id);
  if (linked) return linked;
  if (!job.resets?.length) return undefined;
  return items.find((i) => {
    const k = itemKey(i);
    return !!k && job.resets!.includes(k);
  });
}

/** How urgent a job is: the worst of the tracked services it is or helps with. */
export function jobDue(job: Job, items: MaintItem[], odoKm: number): JobDue {
  let worst: JobDue = null;
  for (const i of items) {
    const k = itemKey(i);
    if (i.job !== job.id && (!k || !touches(job, k))) continue;
    const tone = serviceStatus(i, odoKm).tone;
    if (tone === 'over') return 'over';
    if (tone === 'warn') worst = 'warn';
  }
  return worst;
}

/** The vehicle's kind: its own, else the rider's only kind; the demo bike is a motorcycle. */
export function kindOf(bike: Bike, riderKinds: VehicleType[]): VehicleType | null {
  if (bike.kind) return bike.kind;
  if (isDemoModeActive()) return 'motorcycle';
  return riderKinds.length === 1 ? riderKinds[0] : null;
}

const TEMPLATES_FOR: Record<VehicleType, { key: MaintPartKey; name: string; intervalKm: number }[]> = {
  motorcycle: DEFAULT_MAINT_TEMPLATES,
  car: CAR_MAINT_TEMPLATES,
  bicycle: CYCLE_MAINT_TEMPLATES,
  ebike: CYCLE_MAINT_TEMPLATES,
  escooter: SCOOTER_MAINT_TEMPLATES,
};

export interface TrackPrefill {
  name: string;
  intervalKm: number;
  months?: number;
  job: string;
}

/** What tracking a job in Maintenance starts with: its preset service where it is one, else its own schedule. Null when it isn't done on a schedule (a puncture). */
export function trackDefaults(job: Job, kind: VehicleType): TrackPrefill | null {
  const t = job.resets?.map((k) => (TEMPLATES_FOR[kind] ?? []).find((x) => x.key === k)).find(Boolean);
  if (t) return { name: t.name, intervalKm: t.intervalKm, job: job.id };
  if (!job.every) return null;
  // Time-only checks still need a distance: one far enough off that the months come first.
  // A check that goes by time alone gets a distance far off, round in the rider's own unit.
  const far = currentUnits().distance === 'km' ? 20000 : 12000 * 1.609344;
  return { name: job.title, intervalKm: job.every.km ?? far, months: job.every.months, job: job.id };
}
