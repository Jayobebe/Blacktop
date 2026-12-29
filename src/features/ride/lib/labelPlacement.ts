/**
 * Where the flyover's labels stand round their pins (imports nothing: `npm run replay:check`). To the side of
 * the pin first, never over the road ahead; where that would cover another label or a pin, on another bearing
 * round its own pin, further out if need be. A label keeps the bearing it has until another is clearly better,
 * so nothing hops about as the road bends.
 */
export interface Label {
  id: string;
  /** The pin. */
  x: number;
  y: number;
  /** The pin's radius. */
  r: number;
  w: number;
  h: number;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Degrees clockwise from the right, and how much each is minded: the sides, then below, then above (the road ahead is up the screen). */
const BEARINGS: Array<[number, number]> = [
  [0, 0],
  [180, 0],
  [30, 8],
  [150, 8],
  [-30, 14],
  [-150, 14],
  [60, 20],
  [120, 20],
  [90, 26],
  [-60, 40],
  [-120, 40],
  [-90, 70],
];
const OUT = [0, 26, 60, 110];
const KEEP = 30;

const over = (a: Box, b: Box, room = 4) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room;
const covers = (b: Box, x: number, y: number, room: number) => x > b.x - room && x < b.x + b.w + room && y > b.y - room && y < b.y + b.h + room;

/**
 * Boxes for the labels, in the order given (the first gets the pick). `ahead` is the road still to come and
 * `behind` the road ridden, as points on the screen; `taken` is what's already drawn there, `pins` ones with
 * no label, and `gap` the room between a pin and its label. `kept` remembers
 * each label's bearing between frames.
 */
export function placeLabels(
  labels: Label[],
  o: { width: number; height: number; ahead: Array<[number, number]>; behind?: Array<[number, number]>; taken?: Box[]; pins?: Array<{ x: number; y: number; r: number }>; kept: Map<string, number>; gap?: number },
): Map<string, Box> {
  const out = new Map<string, Box>();
  const boxes = [...(o.taken ?? [])];
  for (const l of labels) {
    let best = Infinity;
    let at: Box = { x: l.x, y: l.y, w: l.w, h: l.h };
    let which = 0;
    BEARINGS.forEach(([deg, mind], i) => {
      const [cx, cy] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];
      const half = Math.min(Math.abs(cx) > 0.01 ? l.w / 2 / Math.abs(cx) : Infinity, Math.abs(cy) > 0.01 ? l.h / 2 / Math.abs(cy) : Infinity);
      OUT.forEach((far, j) => {
        const d = l.r + (o.gap ?? 14) + far + half;
        const box = { x: l.x + cx * d - l.w / 2, y: l.y + cy * d - l.h / 2, w: l.w, h: l.h };
        const slot = i * OUT.length + j;
        let cost = mind + far * 0.6 + (o.kept.get(l.id) === slot ? 0 : KEEP);
        if (box.x < 8 || box.y < 8 || box.x + box.w > o.width - 8 || box.y + box.h > o.height - 8) cost += 3000;
        for (const b of boxes) if (over(box, b)) cost += 2000;
        for (const p of [...labels, ...(o.pins ?? [])]) if (covers(box, p.x, p.y, p.r + 3)) cost += 900;
        for (const [x, y] of o.ahead) if (covers(box, x, y, 5)) cost += 60;
        for (const [x, y] of o.behind ?? []) if (covers(box, x, y, 3)) cost += 6;
        if (cost < best) {
          best = cost;
          at = box;
          which = slot;
        }
      });
    });
    o.kept.set(l.id, which);
    out.set(l.id, at);
    boxes.push(at);
  }
  return out;
}
