import { useMemo } from 'react';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { LearnTrack } from '../lib/circuitNotes';

/**
 * The circuit being learnt, drawn from its own line: every note's corners numbered from the start
 * line, the ones on the top card lit, and a dot where the lap has got to. With `upTo` (the test)
 * nothing past that far round is drawn, so the lap draws itself as it's remembered.
 */
export function LapMap({ track, along, current, upTo, onPick, className }: { track: LearnTrack; along: number; current: number; upTo?: number; onPick?: (note: number) => void; className?: string }) {
  const { circuit, notes } = track;
  const draw = useMemo(() => {
    const { line, length } = circuit;
    const mLng = Math.cos((line[0][1] * Math.PI) / 180);
    const xy = line.map(([lng, lat]) => [lng * mLng, -lat]);
    const [xs, ys] = [xy.map((p) => p[0]), xy.map((p) => p[1])];
    const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // Turned on its side when it's taller than wide: the box it's drawn in is wide.
    const tall = maxY - minY > (maxX - minX) * 1.15;
    const [w, h] = tall ? [maxY - minY, maxX - minX] : [maxX - minX, maxY - minY];
    const s = Math.min(176 / w, 96 / h);
    const pts = xy.map(([x, y]) => (tall ? [100 + (y - (minY + maxY) / 2) * s, 60 - (x - (minX + maxX) / 2) * s] : [100 + (x - (minX + maxX) / 2) * s, 60 + (y - (minY + maxY) / 2) * s]));
    const at = (d: number) => pts[Math.floor((((d % length) + length) % length) / length * pts.length) % pts.length];
    const path = (a: number, b: number) => {
      const [i, j] = [Math.max(0, Math.floor((a / length) * pts.length)), Math.min(pts.length, Math.ceil((b / length) * pts.length))];
      const part = pts.slice(i, j);
      if (j === pts.length) part.push(pts[0]);
      return part.map((p, k) => `${k ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('');
    };
    // Each number sits off the road, on the outside of its corner, moved on when another is there already.
    const labels: { x: number; y: number; note: number; n: number }[] = [];
    notes.forEach((note, i) =>
      note.corners.forEach((c, k) => {
        const mid = (c.along + c.end) / 2;
        const [x, y] = at(mid);
        const [a, b] = [at(mid - length / 60), at(mid + length / 60)];
        const out = Math.atan2(y - (a[1] + b[1]) / 2, x - (a[0] + b[0]) / 2);
        let spot = { x: x + Math.cos(out) * 8, y: y + Math.sin(out) * 8 };
        for (let turn = 0; turn < 12; turn++) {
          const way = out + (turn % 2 ? -1 : 1) * Math.ceil(turn / 2) * 0.5;
          const p = { x: x + Math.cos(way) * 8, y: y + Math.sin(way) * 8 };
          if (labels.every((l) => Math.hypot(l.x - p.x, l.y - p.y) > 8.5) && pts.every((q) => Math.hypot(q[0] - p.x, q[1] - p.y) > 5)) {
            spot = p;
            break;
          }
        }
        labels.push({ ...spot, note: i, n: note.first + k });
      }),
    );
    const [s0, s1] = [pts[0], pts[2 % pts.length]];
    const way = Math.atan2(s1[1] - s0[1], s1[0] - s0[0]) + Math.PI / 2;
    return { path, at, labels, start: [s0[0] - Math.cos(way) * 5, s0[1] - Math.sin(way) * 5, s0[0] + Math.cos(way) * 5, s0[1] + Math.sin(way) * 5] };
  }, [circuit, notes]);

  const end = upTo ?? circuit.length;
  const [x, y] = draw.at(along);
  const lit = notes[current];
  return (
    <div className={cn('rounded-3xl border border-border bg-card/50 p-1', className)}>
      <svg viewBox="0 0 200 120" className="w-full h-full" role="img" aria-label={tr("Track map")}>
        <path d={draw.path(0, end)} fill="none" stroke="black" strokeOpacity={0.6} strokeWidth={6.5} strokeLinejoin="round" strokeLinecap="round" />
        <path d={draw.path(0, end)} fill="none" stroke="white" strokeOpacity={0.75} strokeWidth={3.4} strokeLinejoin="round" strokeLinecap="round" />
        {lit && <path d={draw.path(lit.along, lit.end)} fill="none" style={{ stroke: 'hsl(var(--accent))' }} strokeWidth={4.4} strokeLinejoin="round" strokeLinecap="round" />}
        <line x1={draw.start[0]} y1={draw.start[1]} x2={draw.start[2]} y2={draw.start[3]} stroke="white" strokeWidth={2} strokeLinecap="round" />
        {draw.labels.map((l) => {
          if (notes[l.note].along > end) return null;
          const on = l.note === current;
          return (
            <g key={l.n} onClick={onPick && (() => onPick(l.note))} className={onPick && 'cursor-pointer'}>
              {onPick && <circle cx={l.x} cy={l.y} r={8} fill="transparent" />}
              <circle cx={l.x} cy={l.y} r={3.9} style={{ fill: on ? 'hsl(var(--accent))' : 'hsl(var(--card))', stroke: on ? 'black' : 'hsl(var(--border))' }} strokeWidth={0.5} />
              <text x={l.x} y={l.y + 1.7} textAnchor="middle" fontSize={4.8} fontWeight={800} style={{ fill: on ? 'hsl(var(--accent-foreground))' : 'hsl(var(--foreground))' }}>
                {l.n}
              </text>
            </g>
          );
        })}
        <circle cx={x} cy={y} r={3.2} fill="white" style={{ stroke: 'hsl(var(--accent))' }} strokeWidth={1.6} />
      </svg>
    </div>
  );
}
