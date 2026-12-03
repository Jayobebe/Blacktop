import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flag, Ghost, Pause, Play, Search, Smartphone, Timer, Trophy, Hand } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SlidingPill } from '@/components/SlidingPill';
import { PixelLoader } from '@/components/PixelLoader';
import { HeaderButton } from '@/components/PageHeader';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { haptics } from '@/lib/haptics';
import { kmText, speedFigure, speedUnitText } from '@/lib/units';
import { requestMotionAccess } from '@/lib/motionPermission';
import { getLastView } from '@/features/map/lib/lastView';
import { LIBRARY_ATTRIBUTION, loadCircuit, loadCircuitIndex, nearbyCircuits, searchCircuits, type LibraryCircuit } from '@/features/track/lib/circuitLibrary';
import { CATALOG, SPECS, categoryOf } from '@/features/switchback/lib/catalog';
import { useVault } from '@/features/switchback/lib/store';
import { payArcadeGame } from '@/features/switchback/light';
import type { BattleCard } from '@/features/switchback/types';
import { buildTrack, gapText, lapText, SEG_M, type GameTrack } from './track';
import { drawFrame, drawMinimap, machineFor, step, type Machine, type Racer } from './engine';
import { bestFor, ghostAt, ghostSamples, ghostTimeAt, lastPicks, offerLap, setLastPicks } from './ghosts';

const LAPS = 3;
const FAMOUS = ['silverstone', 'spa', 'monza', 'suzuka', 'brands hatch', 'laguna seca', 'nurburgring', 'mugello'];

type Phase = 'setup' | 'loading' | 'countdown' | 'racing' | 'paused' | 'done';

interface Props {
  accent: string;
  showSpeed: boolean;
}

/**
 * Ghost Lap: an arcade lap racer on real circuits (the Track Day library and
 * kart tracks), in a SwitchBack card's machine, against the ghost of your own
 * best lap there. Three laps a race; tilt the phone or hold the thumb pads to
 * steer, the throttle is always open, hold Brake for the bends.
 */
export function GhostLap({ accent, showSpeed }: Props) {
  const [phase, setPhase] = useState<Phase>('setup');
  const [circuits, setCircuits] = useState<LibraryCircuit[] | null>(null);
  const [query, setQuery] = useState('');
  const picks = useMemo(() => lastPicks(), []);
  const [trackId, setTrackId] = useState<number | null>(picks.track ?? null);
  const [cardId, setCardId] = useState<string>(picks.card ?? 'mx5');
  const [controls, setControls] = useState<'tilt' | 'thumbs'>(picks.controls ?? 'thumbs');
  const [track, setTrack] = useState<GameTrack | null>(null);
  const { owned, rewards } = useVault();

  // Every Road shelf card can be driven; any other card once it's held.
  const cards = useMemo(() => {
    const held = new Set([...(owned ?? []), ...(rewards ?? [])]);
    return CATALOG.filter((c) => categoryOf(c) === 'road' || held.has(c.id)).sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
  }, [owned, rewards]);
  const card = cards.find((c) => c.id === cardId) ?? cards[0];

  useEffect(() => {
    loadCircuitIndex()
      .then(setCircuits)
      .catch(() => setCircuits([]));
  }, []);

  const shown = useMemo(() => {
    if (!circuits) return [];
    if (query.trim()) return searchCircuits(circuits, query, getLastView(), 12);
    const near = getLastView();
    const close = near ? nearbyCircuits(circuits, near, 300, 6) : [];
    const famous = FAMOUS.flatMap((q) => searchCircuits(circuits, q, null, 1));
    const seen = new Set<number>();
    return [...(trackId ? circuits.filter((c) => c.id === trackId) : []), ...close, ...famous].filter((c) => !seen.has(c.id) && seen.add(c.id)).slice(0, 12);
  }, [circuits, query, trackId]);
  const picked = circuits?.find((c) => c.id === trackId) ?? null;

  const start = async () => {
    if (!picked || !card) return;
    haptics.tick();
    if (controls === 'tilt') {
      const ok = await requestMotionAccess();
      if (!ok) {
        toast(tr("Tilt needs motion access: steering with your thumbs instead."));
        setControls('thumbs');
      }
    }
    setLastPicks({ track: picked.id, card: card.id, controls });
    setPhase('loading');
    try {
      const layout = await loadCircuit(picked.id);
      setTrack(buildTrack(layout.loop));
      setPhase('countdown');
    } catch {
      toast.error(tr("That track couldn't be loaded. Try another."));
      setPhase('setup');
    }
  };

  if (phase !== 'setup' && phase !== 'loading' && track && picked && card) {
    return (
      <Race
        key={`${picked.id}:${card.id}`}
        track={track}
        circuit={picked}
        card={card}
        controls={controls}
        accent={accent}
        showSpeed={showSpeed}
        phase={phase}
        setPhase={setPhase}
        onQuit={() => setPhase('setup')}
      />
    );
  }

  const best = picked ? bestFor(picked.id) : null;
  return (
    <div className="h-full overflow-y-auto px-4 pb-6 space-y-5">
      <section>
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-2">{tr("Track")}</h2>
        <div className="relative" data-tip="ghost-track">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tr("Search circuits and kart tracks")} className="pl-9 h-12" />
        </div>
        {!circuits ? (
          <div className="py-6 flex justify-center text-muted-foreground">
            <PixelLoader />
          </div>
        ) : (
          <ul className="mt-2 space-y-1.5">
            {shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setTrackId(c.id)}
                  aria-pressed={c.id === trackId}
                  className={cn(
                    'w-full min-h-12 rounded-xl border px-3 py-2 text-left flex items-center gap-3 pressable',
                    c.id === trackId ? 'border-accent bg-accent/10' : 'border-border/50 bg-card/40',
                  )}
                >
                  <Flag className="w-4 h-4 shrink-0 text-accent-2" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate">{c.name}</span>
                    <span className="block text-[11px] text-muted-foreground">
                      {[kmText(c.length / 1000), c.sport === 'karting' ? tr("Kart track") : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {bestFor(c.id) && (
                    <span className="text-[11px] font-mono text-muted-foreground inline-flex items-center gap-1">
                      <Ghost className="w-3.5 h-3.5" />
                      {lapText(bestFor(c.id)!.ms)}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="text-sm text-muted-foreground py-3">{tr("No tracks found.")}</li>}
          </ul>
        )}
        <p className="mt-2 text-[10px] text-muted-foreground/70">{LIBRARY_ATTRIBUTION}</p>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-2">{tr("Machine")}</h2>
        <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" data-tip="ghost-machine" data-no-swipe>
          {cards.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCardId(c.id)}
              aria-pressed={c.id === card?.id}
              className={cn('shrink-0 w-32 rounded-xl border p-2 text-left pressable', c.id === card?.id ? 'border-accent bg-accent/10' : 'border-border/50 bg-card/40')}
            >
              <div className="h-14 flex items-center justify-center">
                {c.image ? <img src={c.image} alt="" className="max-h-14 max-w-full [image-rendering:pixelated]" draggable={false} /> : null}
              </div>
              <p className="mt-1 text-[11px] font-semibold leading-tight line-clamp-2">
                {c.manufacturer} {c.name}
              </p>
              <p className="mt-1 text-[10px] text-muted-foreground font-mono">
                {SPECS[c.id] ? `${speedFigure(SPECS[c.id].vmaxKmh / 1.609344)} ${speedUnitText()}` : ''}
              </p>
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-[11px] text-muted-foreground">{tr("Every Road shelf car and bike, and any SwitchBack card you hold. Top speed is the real one; the G-force rating pulls, Corners grips.")}</p>
      </section>

      <section>
        <h2 className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-2">{tr("Steering")}</h2>
        <div role="radiogroup" className="relative grid grid-cols-2 p-1 rounded-xl bg-card/50 border border-border/50" data-tip="ghost-steer">
          <SlidingPill />
          {(['tilt', 'thumbs'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={controls === k}
              onClick={() => setControls(k)}
              className={cn('relative z-[1] min-h-11 rounded-lg text-sm font-medium inline-flex items-center justify-center gap-1.5', controls === k ? 'text-accent-foreground' : 'text-muted-foreground')}
            >
              {k === 'tilt' ? <Smartphone className="w-4 h-4" /> : <Hand className="w-4 h-4" />}
              {k === 'tilt' ? tr("Tilt") : tr("Thumbs")}
            </button>
          ))}
        </div>
      </section>

      <Button className="w-full h-14 rounded-2xl text-base gap-2" disabled={!picked || !card || phase === 'loading'} onClick={() => void start()} data-tip="ghost-start">
        {phase === 'loading' ? <PixelLoader /> : <Flag className="w-5 h-5" />}
        {picked ? tr("Race {0}", [picked.name]) : tr("Pick a track")}
      </Button>
      {best && (
        <p className="text-center text-xs text-muted-foreground inline-flex w-full items-center justify-center gap-1.5">
          <Ghost className="w-3.5 h-3.5" />
          {tr("Your ghost: {0}", [lapText(best.ms)])}
        </p>
      )}
    </div>
  );
}

// ── The race ─────────────────────────────────────────────────────────────────

interface RaceProps {
  track: GameTrack;
  circuit: LibraryCircuit;
  card: BattleCard;
  controls: 'tilt' | 'thumbs';
  accent: string;
  showSpeed: boolean;
  phase: Phase;
  setPhase: (p: Phase) => void;
  onQuit: () => void;
}

interface Hud {
  lap: number;
  lapMs: number;
  bestMs: number | null;
  gap: number | null;
  mph: number;
  count: number;
}

function Race({ track, circuit, card, controls, accent, showSpeed, phase, setPhase, onQuit }: RaceProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef<Phase>(phase);
  phaseRef.current = phase;
  const machine: Machine = useMemo(() => machineFor(card, SPECS[card.id]?.vmaxKmh ?? 200), [card]);
  const stored = useMemo(() => bestFor(circuit.id), [circuit.id]);
  const ghostRef = useRef<Array<[number, number]>>(stored ? ghostSamples(stored) : []);
  const bestRef = useRef<number | null>(stored?.ms ?? null);
  const steerRef = useRef({ left: false, right: false, tilt: 0, zero: null as number | null });
  const brakeRef = useRef(false);
  const [hud, setHud] = useState<Hud>({ lap: 1, lapMs: 0, bestMs: stored?.ms ?? null, gap: null, mph: 0, count: 3 });
  const [result, setResult] = useState<{ total: number; laps: number[]; best: boolean } | null>(null);

  // Race state, outside React: the loop mutates it every frame.
  const race = useRef({ me: { z: 0, x: 0, v: 0, lean: 0 } as Racer, lapStart: 0, clock: 0, laps: [] as number[], samples: [] as Array<[number, number]>, nextSample: 0, countdown: 3, sky: 0 });

  // Tilt: how far the phone is turned like a steering wheel, measured from how it was held at the start.
  useEffect(() => {
    if (controls !== 'tilt') return;
    const on = (e: DeviceOrientationEvent) => {
      const angle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
      const a = angle === 90 ? e.beta ?? 0 : angle === 270 || angle === -90 ? -(e.beta ?? 0) : angle === 180 ? -(e.gamma ?? 0) : e.gamma ?? 0;
      const s = steerRef.current;
      if (s.zero === null) s.zero = a;
      const d = a - s.zero;
      s.tilt = Math.abs(d) < 2 ? 0 : Math.max(-1, Math.min(1, d / 22));
    };
    window.addEventListener('deviceorientation', on);
    return () => window.removeEventListener('deviceorientation', on);
  }, [controls]);

  // Keyboard, for a computer.
  useEffect(() => {
    const set = (e: KeyboardEvent, down: boolean) => {
      if (e.key === 'ArrowLeft' || e.key === 'a') steerRef.current.left = down;
      else if (e.key === 'ArrowRight' || e.key === 'd') steerRef.current.right = down;
      else if (e.key === 'ArrowDown' || e.key === ' ' || e.key === 's') brakeRef.current = down;
      else return;
      e.preventDefault();
    };
    const d = (e: KeyboardEvent) => set(e, true);
    const u = (e: KeyboardEvent) => set(e, false);
    window.addEventListener('keydown', d);
    window.addEventListener('keyup', u);
    return () => {
      window.removeEventListener('keydown', d);
      window.removeEventListener('keyup', u);
    };
  }, []);

  // Paused while the page is hidden.
  useEffect(() => {
    const on = () => document.hidden && phaseRef.current === 'racing' && setPhase('paused');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [setPhase]);

  const finishLap = useCallback(
    (ms: number) => {
      const r = race.current;
      r.laps.push(ms);
      const isBest = offerLap(circuit.id, ms, card.id, r.samples);
      if (isBest) {
        bestRef.current = ms;
        ghostRef.current = r.samples.slice();
        haptics.success();
        toast.success(tr("New best lap: {0}", [lapText(ms)]));
      }
      r.samples = [];
      r.nextSample = 0;
      return isBest;
    },
    [card.id, circuit.id],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let hudAt = 0;
    let anyBest = false;

    const size = () => {
      const rect = canvas.getBoundingClientRect();
      // Blocky on purpose: about 3 screen pixels to one of the game's.
      const k = Math.max(2, Math.round(Math.min(rect.width, rect.height) / 180));
      canvas.width = Math.max(120, Math.round(rect.width / k));
      canvas.height = Math.max(120, Math.round(rect.height / k));
      ctx.imageSmoothingEnabled = false;
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(canvas);

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const r = race.current;
      const p = phaseRef.current;
      if (p === 'countdown') {
        r.countdown -= dt;
        if (r.countdown <= 0) {
          r.lapStart = 0;
          r.clock = 0;
          setPhase('racing');
          haptics.tick();
        }
      } else if (p === 'racing') {
        r.clock += dt * 1000;
        const s = steerRef.current;
        const steer = controls === 'tilt' ? s.tilt : (s.right ? 1 : 0) - (s.left ? 1 : 0);
        const lapBefore = Math.floor(r.me.z / track.length);
        step(r.me, machine, track, { steer, brake: brakeRef.current }, dt);
        const lapNow = Math.floor(r.me.z / track.length);
        const lapMs = r.clock - r.lapStart;
        // Where the lap was, every tenth of a second, for its ghost.
        if (r.me.z >= 0 && lapMs >= r.nextSample) {
          r.samples.push([r.me.z - lapNow * track.length, r.me.x]);
          r.nextSample += 100;
        }
        r.sky += track.segments[Math.floor(Math.max(0, r.me.z) / SEG_M) % track.segments.length].curve * r.me.v * dt * 0.08;
        if (lapNow > lapBefore && lapNow >= 1) {
          anyBest = finishLap(lapMs) || anyBest;
          r.lapStart = r.clock;
          if (r.laps.length >= LAPS) {
            const total = r.laps.reduce((a, b) => a + b, 0);
            setResult({ total, laps: [...r.laps], best: anyBest });
            setPhase('done');
            void payArcadeGame('ghost-lap', anyBest);
          }
        }
      }

      const lapMs = r.clock - r.lapStart;
      const ghost = ghostRef.current.length && p !== 'countdown' ? ghostAt(ghostRef.current, lapMs) : null;
      const lapIndex = Math.max(0, Math.floor(r.me.z / track.length));
      const ghostZ = ghost ? ghost.z + lapIndex * track.length : null;
      drawFrame(ctx, canvas.width, canvas.height, track, r.me, machine, ghost && ghostZ !== null ? { z: ghostZ, x: ghost.x } : null, { accent, ghost: true }, r.sky, now / 1000);
      const mm = Math.round(Math.min(canvas.width, canvas.height) * 0.28);
      drawMinimap(ctx, track, canvas.width - mm - 4, 4, mm, [
        ...(ghostZ !== null ? [{ z: ghostZ, colour: '#9fd8ff' }] : []),
        { z: Math.max(0, r.me.z), colour: accent },
      ]);

      // The readouts, a few times a second.
      if (now - hudAt > 120) {
        hudAt = now;
        const zIn = Math.max(0, r.me.z - lapIndex * track.length);
        const gt = ghostRef.current.length ? ghostTimeAt(ghostRef.current, zIn) : null;
        setHud({
          lap: Math.min(LAPS, r.laps.length + 1),
          lapMs: p === 'countdown' ? 0 : lapMs,
          bestMs: bestRef.current,
          gap: gt !== null && p === 'racing' && zIn > 30 ? lapMs - gt : null,
          mph: r.me.v * 2.23694,
          count: Math.ceil(r.countdown),
        });
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [accent, controls, finishLap, machine, setPhase, track]);

  const again = () => {
    race.current = { me: { z: 0, x: 0, v: 0, lean: 0 }, lapStart: 0, clock: 0, laps: [], samples: [], nextSample: 0, countdown: 3, sky: 0 };
    steerRef.current.zero = null;
    setResult(null);
    setPhase('countdown');
  };

  const hold = (key: 'left' | 'right' | 'brake', down: boolean) => {
    if (key === 'brake') brakeRef.current = down;
    else steerRef.current[key] = down;
  };
  const pad = (key: 'left' | 'right' | 'brake') => ({
    onPointerDown: (e: React.PointerEvent) => {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      hold(key, true);
    },
    onPointerUp: () => hold(key, false),
    onPointerCancel: () => hold(key, false),
    onLostPointerCapture: () => hold(key, false),
  });

  return (
    <div className="relative h-full w-full bg-black select-none hold-target" data-no-swipe data-no-pull>
      <canvas ref={canvasRef} className="absolute inset-0 w-full h-full [image-rendering:pixelated]" aria-label={tr("Ghost Lap")} />

      {/* Readouts */}
      <div className="absolute left-3 top-3 font-mono text-white drop-shadow-[0_1px_0_rgba(0,0,0,0.9)] pointer-events-none">
        <p className="text-[11px] uppercase tracking-[0.16em] text-white/70">{tr("Lap {0} of {1}", [hud.lap, LAPS])}</p>
        <p className="text-2xl font-black tabular-nums">{lapText(hud.lapMs) === '--' ? '0:00.000' : lapText(hud.lapMs)}</p>
        <p className="text-[12px] text-white/80 inline-flex items-center gap-1">
          <Ghost className="w-3.5 h-3.5" />
          {hud.bestMs ? lapText(hud.bestMs) : tr("No ghost yet")}
        </p>
        {hud.gap !== null && <p className={cn('text-lg font-black tabular-nums', hud.gap <= 0 ? 'text-[#4cc38a]' : 'text-[#ff6b5e]')}>{gapText(hud.gap)}</p>}
      </div>
      {showSpeed && (
        <div className="absolute left-1/2 -translate-x-1/2 top-3 font-mono text-white text-center drop-shadow-[0_1px_0_rgba(0,0,0,0.9)] pointer-events-none">
          <p className="text-3xl font-black tabular-nums leading-none">{speedFigure(hud.mph)}</p>
          <p className="text-[10px] text-white/70">{speedUnitText()}</p>
        </div>
      )}
      <div className="absolute right-3 bottom-[calc(0.75rem+var(--safe-bottom))] flex flex-col items-end gap-2">
        {(phase === 'racing' || phase === 'paused') && (
          <HeaderButton onClick={() => setPhase(phase === 'paused' ? 'racing' : 'paused')} aria-label={phase === 'paused' ? tr("Carry on") : tr("Pause")}>
            {phase === 'paused' ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
          </HeaderButton>
        )}
        <button
          type="button"
          {...pad('brake')}
          className="w-24 h-24 rounded-2xl border-2 border-[#ff6b5e]/80 bg-[#ff6b5e]/20 text-white font-black uppercase tracking-[0.14em] text-sm active:bg-[#ff6b5e]/50"
          aria-label={tr("Brake")}
        >
          {tr("Brake")}
        </button>
      </div>
      {controls === 'thumbs' && (
        <div className="absolute left-3 bottom-[calc(0.75rem+var(--safe-bottom))] flex gap-2">
          <button type="button" {...pad('left')} aria-label={tr("Steer left")} className="w-20 h-24 rounded-2xl border-2 border-white/40 bg-white/10 text-white text-3xl font-black active:bg-white/30">
            ‹
          </button>
          <button type="button" {...pad('right')} aria-label={tr("Steer right")} className="w-20 h-24 rounded-2xl border-2 border-white/40 bg-white/10 text-white text-3xl font-black active:bg-white/30">
            ›
          </button>
        </div>
      )}

      {phase === 'countdown' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <p key={hud.count} className="text-7xl font-black text-white drop-shadow-[0_3px_0_rgba(0,0,0,0.9)] animate-scale-in">{hud.count > 0 ? hud.count : tr("Go")}</p>
        </div>
      )}
      {phase === 'paused' && (
        <div className="absolute inset-0 bg-black/60 flex flex-col items-center justify-center gap-3 p-6">
          <p className="text-xl font-black text-white">{tr("Paused")}</p>
          <Button className="w-56 h-12 rounded-2xl gap-2" onClick={() => setPhase('racing')}>
            <Play className="w-5 h-5" /> {tr("Carry on")}
          </Button>
          <Button variant="outline" className="w-56 h-12 rounded-2xl" onClick={onQuit}>
            {tr("Change track")}
          </Button>
        </div>
      )}
      {phase === 'done' && result && (
        <div className="absolute inset-0 bg-black/70 flex items-center justify-center p-6 safe-frame">
          <div className="w-full max-w-xs rounded-2xl border border-border/60 bg-card/90 p-5 text-center space-y-3 max-h-full overflow-y-auto">
            <Trophy className={cn('w-10 h-10 mx-auto', result.best ? 'text-[#ffd43b]' : 'text-accent')} />
            <p className="text-lg font-black">{result.best ? tr("New best lap!") : tr("Race done")}</p>
            <p className="text-sm text-muted-foreground">{circuit.name}</p>
            <ul className="font-mono text-sm space-y-1">
              {result.laps.map((ms, i) => (
                <li key={i} className={cn('flex justify-between', ms === Math.min(...result.laps) && 'text-accent font-bold')}>
                  <span>{tr("Lap {0}", [i + 1])}</span>
                  <span>{lapText(ms)}</span>
                </li>
              ))}
              <li className="flex justify-between border-t border-border/60 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Timer className="w-3.5 h-3.5" />
                  {tr("Total")}
                </span>
                <span>{lapText(result.total)}</span>
              </li>
            </ul>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <Button variant="outline" className="h-12 rounded-xl" onClick={onQuit}>
                {tr("Change track")}
              </Button>
              <Button className="h-12 rounded-xl" onClick={again}>
                {tr("Race again")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
