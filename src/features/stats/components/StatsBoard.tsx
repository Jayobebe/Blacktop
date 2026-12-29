import { useEffect, useMemo, useState } from 'react';
import { tr } from '@/lib/i18n';
import { formatDistance, formatDuration, getDistanceLabel } from '@/lib/format';
import { heightText, milesText, speedFigure, speedText, speedUnitText } from '@/lib/units';
import { useSettings } from '@/features/settings';
import { useExperience } from '@/features/experience';
import { useGarage } from '@/features/garage';
import { useRideHistory, usePeaksHidden, withBurnedRides, PEAK_HIDDEN, analyseCorners, gradeFor } from '@/features/ride';
import { GForceCircle } from '@/components/GForceCircle';
import { lifetime } from '../lib/lifetime';
import { ROADS, heldRoads, useRoadsHeld } from '@/features/roadcards/lib/roadCards';
import { Arrive, InstrumentCard } from './InstrumentCard';
import { Bezel, Dial, GradeStamp, HeatGrid, KeyTags, LeanGauge, Milestone, Mountain, Odometer, ReceiptPile, RoadSign, TogetherRing, WeekBars, niceMax } from './Instruments';

const EARTH_MI = 24901;
const EVEREST_M = 8849;
const lang = () => document.documentElement.lang || undefined;


/** Corner grades from the latest rides (reads their tracks, so once, after the page has drawn). */
function useRecentCorners(on: boolean) {
  const { rides } = useRideHistory();
  const [out, setOut] = useState<{ grade: string; count: number; best: number; id: string } | null>(null);
  useEffect(() => {
    if (!on) return;
    const recent = rides
      .filter((r) => !r.track && (r.distance || 0) > 2)
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, 10);
    if (!recent.length) return;
    const run = () => {
      let count = 0;
      let sum = 0;
      let best = 0;
      for (const r of recent) {
        const rep = analyseCorners(r);
        if (!rep.count) continue;
        count += rep.count;
        sum += rep.averageScore * rep.count;
        best = Math.max(best, rep.bestScore);
      }
      setOut(count ? { grade: gradeFor(sum / count), count, best, id: recent[0].id } : null);
    };
    const w = window as unknown as { requestIdleCallback?: (cb: () => void) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(run);
      return () => w.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(run, 300);
    return () => window.clearTimeout(id);
  }, [rides, on]);
  return out;
}

/**
 * The Stats page's figures, each its own instrument (art bible: instruments):
 * shown only where the rider's setup shows that figure elsewhere.
 */
export function StatsBoard() {
  const { stats, allRides } = useRideHistory();
  const { settings } = useSettings();
  const { terms, showGroup, canLean, motorised } = useExperience();
  const { bikes } = useGarage();
  const peaksHidden = usePeaksHidden();
  const roadsHeld = useRoadsHeld();
  const roads = settings.collectiblesEnabled ? heldRoads(roadsHeld) : [];
  // Every ride ever ridden: rides Burn trips cleared off the phone count too.
  const everyRide = useMemo(() => withBurnedRides(allRides), [allRides]);
  const life = useMemo(() => lifetime(everyRide), [everyRide]);
  // Older rides get their towns and heights filled in while Stats is open.
  useEffect(() => {
    let live = true;
    const t = window.setTimeout(() => void import('@/features/ride/lib/backfill').then((m) => m.backfillRides(() => live)), 2500);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, []);
  const kept = useMemo(() => new Set(allRides.map((r) => r.id)), [allRides]);
  const corners = useRecentCorners(motorised && settings.speedFocusEnabled);
  const unit = settings.distanceUnit;
  const distLabel = getDistanceLabel(unit);
  const rideLink = (id: string | undefined) => (id && kept.has(id) ? `/ride/${id}` : '/history');
  const dateOf = (iso: string) => new Date(iso).toLocaleDateString(lang(), { day: 'numeric', month: 'short', year: 'numeric' });

  if (!stats.totalRides) return null;
  const miles = stats.totalDistance;
  const round = miles >= EARTH_MI ? tr("That's {0} times round the world.", [(miles / EARTH_MI).toFixed(1)]) : tr("That's {0}% of the way round the world.", [Math.max(1, Math.round((miles / EARTH_MI) * 100))]);
  const hours = stats.totalDuration / 3600;
  const hoursMax = niceMax(hours * 1.1);
  const weekday = life.favouriteDay != null ? new Date(2024, 0, 1 + life.favouriteDay).toLocaleDateString(lang(), { weekday: 'long' }) : null;
  // History's own figures (every ride, cleared ones included), so Stats never disagrees with it.
  const top = stats.personalTopSpeed || life.topSpeed?.mph || 0;
  const dialMax = Math.max(40, Math.ceil((top * 1.2) / 20) * 20);
  const leanDeep = stats.personalMaxLean || (life.lean ? Math.max(life.lean.left, life.lean.right) : 0);
  const climb = life.climbing;
  const together = life.together;
  const togetherTotal = together.solo + together.convoy + together.passenger;
  const bikeName = (id: string) => bikes.find((b) => b.id === id)?.name;
  const vehicles = life.vehicles.filter((v) => bikeName(v.bikeId)).slice(0, 4);

  // Every card is half width but the wall calendar. With an odd number of
  // halves, one whose object is wide by nature takes a whole row, so nothing
  // stands alone beside a gap and no gauge is stretched.
  const showPlaces = life.places.length > 0;
  const showTop = settings.speedFocusEnabled;
  const showLean = canLean && settings.leanAngleEnabled;
  const showG = settings.gForceEnabled && !!(life.gEnvelope || life.g);
  const showTogether = (showGroup || together.passenger > 0) && togetherTotal > 0;
  const showVehicles = settings.garageEnabled && vehicles.length > 0;
  const halves = [
    'distance',
    'rides',
    'time',
    'weeks',
    climb && 'climb',
    showPlaces && 'places',
    roads.length > 0 && 'roads',
    showTop && 'top',
    showLean && 'lean',
    showG && 'g',
    corners && 'corners',
    showTogether && 'together',
    showVehicles && 'vehicles',
  ].filter(Boolean) as string[];
  const stretch = halves.length % 2 ? (['vehicles', 'places', 'weeks'].find((k) => halves.includes(k)) ?? halves[halves.length - 1]) : null;
  const widen = (key: string) => stretch === key;
  const togetherPct = Math.round((together.convoy / (togetherTotal || 1)) * 100);

  return (
    <div className="grid grid-cols-2 landscape:grid-cols-3 grid-flow-row-dense gap-2.5" data-tip="stats-totals">
      <InstrumentCard label={tr("Distance")} fact={round} to="/history" toLabel={tr("Ride history")}>
        <Arrive className="[container-type:inline-size]">{(t) => <Odometer value={unit === 'km' ? miles * 1.609344 : miles} unit={distLabel} t={t} />}</Arrive>
      </InstrumentCard>

      <InstrumentCard
        label={terms.Rides}
        fact={life.longest ? tr("Your longest was {0}, on {1}.", [milesText(life.longest.miles), dateOf(life.longest.at)]) : tr("Average {0}", [terms.Ride])}
        to={rideLink(life.longest?.id)}
        toLabel={tr("Open it")}
      >
        <Arrive>{(t) => <ReceiptPile count={stats.totalRides} label={terms.rides} t={t} />}</Arrive>
      </InstrumentCard>

      <InstrumentCard
        label={tr("Time on the road")}
        fact={hours >= 24 ? tr("{0} days in the saddle, end to end.", [(hours / 24).toFixed(1)]) : tr("Your longest went on for {0}.", [formatDuration(life.longestTime?.seconds ?? 0)])}
        to={rideLink(life.longestTime?.id)}
        toLabel={tr("Open it")}
      >
        <Arrive>
          {(t) => (
            <Dial
              fraction={hours / hoursMax}
              figure={Math.floor(hours * Math.min(1, t)).toLocaleString()}
              unit={tr("hours")}
              labels={[0, 1, 2, 3, 4].map((i) => String(Math.round((hoursMax * i) / 4)))}
              red={null}
              t={t}
            />
          )}
        </Arrive>
      </InstrumentCard>

      <InstrumentCard wide={widen('weeks')} label={tr("Weeks in a row")} fact={tr("Your best run: {0} weeks in a row.", [life.bestStreak])} to="/calendar" toLabel={tr("Open the calendar")}>
        <Arrive>
          {(t) => (
            <WeekBars weeks={life.recentWeeks} streak={life.streak} t={t} />
          )}
        </Arrive>
      </InstrumentCard>

      <InstrumentCard wide label={tr("Last six months")} fact={weekday ? tr("Your favourite day out: {0}.", [weekday]) : tr("Nothing yet.")} to="/calendar" toLabel={tr("Open the calendar")}>
        <Arrive>{(t) => <HeatGrid days={life.days} t={t} />}</Arrive>
      </InstrumentCard>

      {climb && (
        <InstrumentCard
          wide={widen('climb')}
          label={tr("Climbing")}
          fact={
            <>
              {climb.gain >= EVEREST_M ? tr("That's Everest {0} times over, from sea level.", [Math.floor(climb.gain / EVEREST_M)]) : tr("That's {0}% of the way up Everest.", [Math.max(1, Math.round((climb.gain / EVEREST_M) * 100))])}{' '}
              {climb.highest && tr("Your highest point: {0}.", [heightText(climb.highest.m, unit)])}
            </>
          }
          to={rideLink(climb.highest?.id)}
          toLabel={tr("Open it")}
        >
          <Arrive>
            {(t) => (
              <span className="flex flex-col items-center gap-2.5">
                <Mountain fraction={(climb.gain % EVEREST_M) / EVEREST_M} times={Math.floor(climb.gain / EVEREST_M)} t={t} />
                <span className="font-mono text-lg font-black tracking-tight">{heightText(climb.gain, unit)}</span>
              </span>
            )}
          </Arrive>
        </InstrumentCard>
      )}

      {showPlaces && (
        <InstrumentCard
          wide={widen('places')}
          label={tr("Places")}
          fact={tr("{0} towns so far. You pass through {1} most.", [life.places.length, life.places[0].name])}
          to="/roads"
          toLabel={tr("Your roads")}
        >
          <Arrive>{(t) => <RoadSign rows={life.places.slice(0, 5).map((p) => ({ label: p.name, text: `${p.rides}×` }))} t={t} />}</Arrive>
        </InstrumentCard>
      )}

      {roads.length > 0 && (
        <InstrumentCard wide={widen('roads')} label={tr("Road cards")} fact={tr("The last one you earned: {0}.", [roads[0].name])} to={`/world?road=${roads[0].id}`} toLabel={tr("Open the vault")}>
          <Arrive>{(t) => <Milestone figure={Math.round(roads.length * Math.min(1, t))} of={ROADS.length} t={t} />}</Arrive>
        </InstrumentCard>
      )}

      {showTop && (
        <InstrumentCard
          wide={widen('top')}
          label={tr("Top speed")}
          fact={peaksHidden ? tr("Peaks are private on this phone, so they read --.") : tr("Your average across every ride: {0}.", [speedText(life.avgSpeed)])}
          to={peaksHidden ? undefined : rideLink(life.topSpeed?.id)}
          toLabel={tr("Open it")}
        >
          <Arrive>
            {(t) => (
              <Dial
                fraction={peaksHidden ? null : top / dialMax}
                mark={peaksHidden ? null : life.avgSpeed / dialMax}
                figure={peaksHidden ? PEAK_HIDDEN : String(Math.round(speedFigure(top) * Math.min(1, t)))}
                unit={peaksHidden ? undefined : speedUnitText()}
                labels={[0, 1, 2, 3, 4].map((i) => String(Math.round(speedFigure((dialMax * i) / 4))))}
                t={t}
              />
            )}
          </Arrive>
        </InstrumentCard>
      )}

      {showLean && (
        <InstrumentCard
          wide={widen('lean')}
          label={tr("Max lean")}
          fact={peaksHidden ? tr("Peaks are private on this phone, so they read --.") : life.lean ? tr("Deepest left {0}°, deepest right {1}°.", [Math.round(life.lean.left), Math.round(life.lean.right)]) : leanDeep > 0 ? tr("Your deepest lean: {0}°.", [Math.round(leanDeep)]) : tr("No lean recorded yet.")}
          to={peaksHidden ? undefined : rideLink(life.lean?.id)}
          toLabel={tr("Open it")}
        >
          <Arrive>
            {(t) => (
              <span className="flex flex-col items-center">
                <LeanGauge left={life.lean?.left ?? 0} right={life.lean?.right ?? 0} hidden={peaksHidden} t={t} />
                <span className="font-mono text-2xl font-bold">{peaksHidden ? PEAK_HIDDEN : leanDeep > 0 ? `${Math.round(leanDeep * Math.min(1, t))}°` : '—'}</span>
              </span>
            )}
          </Arrive>
        </InstrumentCard>
      )}

      {showG && (
        <InstrumentCard
          wide={widen('g')}
          label={tr("G-force")}
          fact={
            peaksHidden
              ? tr("Peaks are private on this phone, so they read --.")
              : life.gMax
                ? tr("Hardest braking {0} G, hardest cornering {1} G.", [life.gMax.brake.toFixed(1), Math.max(life.gMax.left, life.gMax.right).toFixed(1)])
                : life.g
                  ? tr("Your hardest moment: {0} G.", [life.g.g.toFixed(1)])
                  : tr("No G-force recorded yet.")
          }
          to={peaksHidden ? undefined : rideLink(life.g?.id)}
          toLabel={tr("Open it")}
        >
          <Bezel>
            {life.gEnvelope && life.gMax ? (
              <GForceCircle envelope={peaksHidden ? [] : life.gEnvelope} max={life.gMax} hidePeaks={peaksHidden} className="w-full" />
            ) : (
              <span className="font-mono text-3xl font-bold text-center">{peaksHidden ? PEAK_HIDDEN : `${(life.g?.g ?? 0).toFixed(1)}G`}</span>
            )}
          </Bezel>
        </InstrumentCard>
      )}

      {corners && (
        <InstrumentCard wide={widen('corners')} label={tr("Corners")} fact={tr("{0} corners graded recently. Your best scored {1}.", [corners.count, corners.best])} to={rideLink(corners.id)} toLabel={tr("Open it")}>
          <Arrive>{(t) => <GradeStamp grade={corners.grade} t={t} />}</Arrive>
        </InstrumentCard>
      )}

      {showTogether && (
        <InstrumentCard
          wide={widen('together')}
          label={tr("Riding together")}
          fact={
            <span className="flex flex-col gap-1">
              <span>{tr("{0}% of your distance was in a convoy.", [Math.round((together.convoy / (together.solo + together.convoy || 1)) * 100)])}</span>
              <span>{tr("On your own")}: {formatDistance(together.solo, unit)} {distLabel}</span>
              <span>{tr("In a convoy")}: {formatDistance(together.convoy, unit)} {distLabel}</span>
              {together.passenger > 0 && <span>{tr("As a passenger")}: {formatDistance(together.passenger, unit)} {distLabel}</span>}
            </span>
          }
          to={settings.blacktopWorldEnabled ? '/world' : '/history'}
          toLabel={settings.blacktopWorldEnabled ? tr("Blacktop World") : tr("Ride history")}
        >
          <Arrive>
            {(t) => (
              <TogetherRing
                t={t}
                centre={`${togetherPct}%`}
                parts={[
                  { value: together.solo, colour: '#9aa0aa' },
                  { value: together.convoy, colour: 'hsl(var(--accent))' },
                  { value: together.passenger, colour: '#eab308' },
                ]}
              />
            )}
          </Arrive>
        </InstrumentCard>
      )}

      {showVehicles && (
        <InstrumentCard
          wide={widen('vehicles')}
          label={tr("Vehicles")}
          fact={tr("{0} has done the most: {1}.", [bikeName(vehicles[0].bikeId)!, milesText(vehicles[0].miles)])}
          to={`/garage?bike=${vehicles[0].bikeId}`}
          toLabel={tr("Open the Garage")}
        >
          <Arrive>{(t) => <KeyTags rows={vehicles.map((v) => ({ label: bikeName(v.bikeId)!, text: `${formatDistance(v.miles, unit)} ${distLabel}` }))} t={t} />}</Arrive>
        </InstrumentCard>
      )}
    </div>
  );
}
