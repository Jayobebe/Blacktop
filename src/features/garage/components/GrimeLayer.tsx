import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { appSoundsOn } from '@/lib/appSound';
import { tuningStatic } from '@/lib/radioFx';
import { isThermal } from '@/lib/thermal';
import type { Grime } from '../lib/grimeMaths';
import { drawGrime, grimeMap, type GrimeMap } from '../lib/grimeArt';

interface Props {
  src: string;
  grime: Grime;
  /** The picture's own classes and place, so the dirt lies exactly on it. */
  className?: string;
  style?: CSSProperties;
  /** Being washed: a finger rubs the dirt off. */
  washing?: boolean;
  /** Bumped to hose the rest off in one go. */
  hose?: number;
  /** The last of it has gone. */
  onClean?: () => void;
}

/** How wide the sponge is, in the picture's pixels, and how much one pass takes off. */
const SPONGE = 10;
const PASS = 0.3;
/** With this little left the rest rinses away by itself. */
const NEARLY = 0.12;
const FOAM_S = 1.4;
const still = () => isThermal() || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** The dirt on a vehicle's picture (lib/grimeArt), and the washing of it. */
export function GrimeLayer({ src, grime, className, style, washing = false, hose = 0, onClean }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [map, setMap] = useState<GrimeMap | null>(null);
  const work = useRef<{ left: Float32Array; foam: Float32Array; total: number } | null>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef(0);
  const ending = useRef(0);
  const clean = useRef(onClean);
  clean.current = onClean;
  const { dust, spray, bugs, salt } = grime;

  useEffect(() => {
    let live = true;
    void grimeMap(src, { dust, spray, bugs, salt }).then((m) => live && setMap(m));
    return () => {
      live = false;
    };
  }, [src, dust, spray, bugs, salt]);

  // Dirty again when a wash is given up half way, or when there's new dirt.
  useEffect(() => {
    if (!map || !canvas.current) return;
    let total = 0;
    for (let i = 0; i < map.w * map.h; i++) total += map.dirt[i * 4 + 3];
    work.current = { left: new Float32Array(map.w * map.h).fill(1), foam: new Float32Array(map.w * map.h), total };
    ending.current = 0;
    drawGrime(canvas.current, map);
    return () => {
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [map, washing]);

  /** Runs only while there's foam to pop or a rinse going on. */
  const run = useCallback(() => {
    if (frame.current || !map) return;
    let before = performance.now();
    const step = (now: number) => {
      frame.current = 0;
      const w = work.current;
      if (!w || !canvas.current) return;
      const dt = Math.min(0.1, Math.max(0, now - before) / 1000);
      before = now;
      let foamy = false;
      let left = 0;
      if (ending.current) ending.current += dt;
      // The rinse: a front of water crossing the vehicle.
      const front = ending.current ? (ending.current / 0.9) * map.w * 1.15 : -1;
      for (let i = 0; i < w.left.length; i++) {
        if (ending.current && i % map.w < front) {
          if (w.left[i] > 0 && map.dirt[i * 4 + 3]) w.foam[i] = Math.max(w.foam[i], 0.8);
          w.left[i] = 0;
        }
        if (w.foam[i] > 0) {
          w.foam[i] = Math.max(0, w.foam[i] - dt / (ending.current ? 0.5 : FOAM_S));
          if (w.foam[i] > 0) foamy = true;
        }
        left += w.left[i] * map.dirt[i * 4 + 3];
      }
      drawGrime(canvas.current, map, w.left, w.foam);
      if (!ending.current && left < w.total * NEARLY) ending.current = 0.001;
      if (ending.current && left <= 0 && !foamy) {
        clean.current?.();
        return;
      }
      if (foamy || ending.current) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [map]);

  useEffect(() => {
    if (!hose || !washing || !map || ending.current) return;
    if (still()) {
      clean.current?.();
      return;
    }
    if (appSoundsOn()) tuningStatic(0.9);
    ending.current = 0.001;
    run();
  }, [hose, washing, map, run]);

  /** Where a finger is in the picture's pixels: the picture is fitted whole inside its box (object-contain). */
  const spot = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const k = Math.min(r.width / map!.w, r.height / map!.h);
    return { x: (e.clientX - r.left - (r.width - map!.w * k) / 2) / k, y: (e.clientY - r.top - (r.height - map!.h * k) / 2) / k };
  };
  const rub = (e: React.PointerEvent) => {
    const w = work.current;
    if (!map || !w || ending.current) return;
    const to = spot(e);
    const from = last.current ?? to;
    last.current = to;
    const far = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = Math.max(1, Math.ceil(far / 4));
    const calm = still();
    for (let s = 1; s <= steps; s++) {
      const cx = from.x + ((to.x - from.x) * s) / steps;
      const cy = from.y + ((to.y - from.y) * s) / steps;
      for (let y = Math.max(0, Math.floor(cy - SPONGE)); y < Math.min(map.h, cy + SPONGE); y++) {
        for (let x = Math.max(0, Math.floor(cx - SPONGE)); x < Math.min(map.w, cx + SPONGE); x++) {
          const d = Math.hypot(x - cx, y - cy);
          const i = y * map.w + x;
          if (d > SPONGE || !map.body[i]) continue;
          w.left[i] = Math.max(0, w.left[i] - PASS * (1 - (d / SPONGE) * 0.6));
          if (!calm) w.foam[i] = 1;
        }
      }
    }
    run();
  };

  return (
    <canvas
      ref={canvas}
      data-grime={washing ? 'washing' : 'on'}
      aria-hidden
      className={className}
      style={{ ...style, touchAction: 'none', pointerEvents: washing ? 'auto' : 'none', imageRendering: 'pixelated' }}
      onPointerDown={(e) => {
        if (!washing) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        last.current = null;
        rub(e);
      }}
      onPointerMove={(e) => washing && last.current && rub(e)}
      onPointerUp={() => (last.current = null)}
      onPointerCancel={() => (last.current = null)}
    />
  );
}
