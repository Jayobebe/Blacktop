import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import { gradeColour, thinProfile, type Climb, type Profile } from '@/lib/climbs';

interface Props {
  /** A clean profile (lib/climbs `cleanProfile`). */
  profile: Profile;
  /** Climbs to mark under the line (a tick at each one's top). */
  climbs?: Climb[];
  /** Plain ink, no colours: the receipt's look, behind its stamp and photo. */
  ink?: boolean;
  /** CSS colour for the ink line. */
  color?: string;
  /** Metres along to mark (the rider's place on it). */
  marker?: number;
  className?: string;
}

const W = 320;
const H = 80;

/**
 * A height profile. In colour: the ground under the line tinted by how steep
 * each stretch is (green to deep red, lib/climbs `gradeColour`), with each
 * climb's top marked. In ink: a faint line and fill, no figures, for the
 * receipt.
 */
export function ClimbProfile({ profile, climbs, ink, color = 'currentColor', marker, className }: Props) {
  const drawn = useMemo(() => {
    const p = thinProfile(profile, 160);
    const n = p.ele.length;
    if (n < 2) return null;
    let lo = Infinity;
    let hi = -Infinity;
    for (const v of p.ele) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
    // At least 60 m of height on the chart, so a flat ride stays flat.
    const span = Math.max(60, hi - lo);
    const base = lo - span * 0.08;
    const top = base + span * 1.2;
    const x = (i: number) => (i / (n - 1)) * W;
    const y = (v: number) => H - ((v - base) / (top - base)) * H;
    const pts = p.ele.map((v, i) => [x(i), y(v)] as const);
    const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
    const total = (n - 1) * p.step;
    // One shape for each run of the same colour (side-by-side columns left hairline seams).
    const cols: Array<{ d: string; fill: string }> = [];
    if (!ink) {
      const w = Math.max(2, Math.round(200 / p.step));
      const colourAt = (k: number) => {
        // Graded over about 400 m (at least two heights either side), so it reads as stretches, not stripes.
        const a = Math.max(0, k - w + 1);
        const b = Math.min(n - 1, k + w);
        return gradeColour(((p.ele[b] - p.ele[a]) / ((b - a) * p.step)) * 100);
      };
      let from = 0;
      let fill = colourAt(0);
      const close = (to: number) => {
        const run = pts.slice(from, to + 1);
        const top = run.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
        cols.push({ d: `${top}L${run[run.length - 1][0].toFixed(1)},${H}L${run[0][0].toFixed(1)},${H}Z`, fill });
      };
      for (let k = 1; k < n - 1; k++) {
        const c = colourAt(k);
        if (c !== fill) {
          close(k);
          from = k;
          fill = c;
        }
      }
      close(n - 1);
    }
    const tops = (climbs ?? [])
      .filter((c) => c.kind === 'climb')
      .map((c) => {
        const i = Math.min(n - 1, Math.round((c.end / total) * (n - 1)));
        return { x: x(i), y: pts[i][1] };
      });
    return { line, area: `${line}L${W},${H}L0,${H}Z`, cols, tops, total };
  }, [profile, climbs, ink]);

  if (!drawn) return null;
  const mx = marker != null && drawn.total > 0 ? Math.min(W, Math.max(0, (marker / drawn.total) * W)) : null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={cn('w-full h-auto block', className)} aria-hidden>
      {ink ? (
        <>
          <path d={drawn.area} fill={color} fillOpacity={0.08} stroke="none" />
          <path d={drawn.line} stroke={color} strokeOpacity={0.35} strokeWidth={2} fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </>
      ) : (
        <>
          {drawn.cols.map((c, i) => (
            <path key={i} d={c.d} fill={c.fill} fillOpacity={0.55} />
          ))}
          <path d={drawn.line} stroke="white" strokeWidth={1.5} fill="none" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
          {drawn.tops.map((t, i) => (
            <path key={i} d={`M${t.x},${t.y - 3}L${t.x},${t.y - 12}`} stroke="white" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          ))}
        </>
      )}
      {mx != null && <path d={`M${mx},0L${mx},${H}`} stroke="hsl(var(--accent))" strokeWidth={2} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
