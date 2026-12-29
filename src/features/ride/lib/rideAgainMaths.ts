/** Ride it again's sums (imports nothing: `npm run replay:check`). */
export type Line = Array<{ lat: number; lng: number; /** Metres along. */ m: number; /** ms */ t: number }>;

/** This far off the ride's own road is another road. */
const OFF_M = 45;
/** A shorter miss than this is a junction or the far side of a dual carriageway. */
const MIN_MISS_M = 120;
const STEP_M = 25;

/** A ride's track as a line with a point about every 25 m, `trim` metres left off each end. */
export function trimLine(points: Array<{ lat: number; lng: number; timestamp: number }>, trim: number, dist: (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => number): Line {
  const all: Line = [];
  let m = 0;
  points.forEach((p, i) => {
    if (i) m += dist(points[i - 1], p);
    if (!all.length || m - all[all.length - 1].m >= STEP_M || i === points.length - 1) all.push({ lat: p.lat, lng: p.lng, m, t: p.timestamp });
  });
  const kept = all.filter((p) => p.m >= trim && p.m <= m - trim);
  const zero = kept[0]?.m ?? 0;
  return kept.map((p) => ({ ...p, m: p.m - zero }));
}

export function pointAt(line: Line, m: number): { lat: number; lng: number } {
  let i = line.findIndex((p) => p.m >= m);
  if (i < 0) i = line.length - 1;
  // One of the ride's own points: on the road, where a point between two might not be.
  if (i > 0 && m - line[i - 1].m < line[i].m - m) i--;
  return { lat: line[i].lat, lng: line[i].lng };
}

/** The stretches of the ride (metres along) that a route doesn't follow. */
export function misses(line: Line, route: [number, number][]): Array<{ from: number; to: number }> {
  if (!line.length || route.length < 2) return line.length ? [{ from: 0, to: line[line.length - 1].m }] : [];
  const M = 111_320;
  const [lng0, lat0] = [line[0].lng, line[0].lat];
  const k = M * Math.cos((lat0 * Math.PI) / 180);
  const xy = route.map(([lng, lat]) => [(lng - lng0) * k, (lat - lat0) * M]);
  const CELL = 200;
  const grid = new Map<string, number[]>();
  for (let i = 1; i < xy.length; i++) {
    const [ax, ay] = xy[i - 1];
    const [bx, by] = xy[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (CELL / 2)));
    for (let s = 0; s <= n; s++) {
      const key = `${Math.floor((ax + ((bx - ax) * s) / n) / CELL)},${Math.floor((ay + ((by - ay) * s) / n) / CELL)}`;
      const list = grid.get(key);
      if (!list) grid.set(key, [i]);
      else if (list[list.length - 1] !== i) list.push(i);
    }
  }
  const near = (p: { lat: number; lng: number }) => {
    const x = (p.lng - lng0) * k;
    const y = (p.lat - lat0) * M;
    const [cx, cy] = [Math.floor(x / CELL), Math.floor(y / CELL)];
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (const i of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const [ax, ay] = xy[i - 1];
          const [bx, by] = xy[i];
          const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
          const u = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
          if (Math.hypot(ax + (bx - ax) * u - x, ay + (by - ay) * u - y) <= OFF_M) return true;
        }
    return false;
  };
  const out: Array<{ from: number; to: number }> = [];
  let from: number | null = null;
  for (const p of line) {
    if (near(p)) {
      if (from != null && p.m - from >= MIN_MISS_M) out.push({ from, to: p.m });
      from = null;
    } else from ??= p.m;
  }
  const end = line[line.length - 1].m;
  if (from != null && end - from >= MIN_MISS_M) out.push({ from, to: end });
  return out;
}
