/** A made-up road for tests: where it starts, and what the made-up routing server says of it. */
export const LAT0 = 53.74;
export const LNG0 = -2.95;
export const M_LAT = 111_320;
export const M_LNG = M_LAT * Math.cos((LAT0 * Math.PI) / 180);

type Piece = { straight: number } | { radius: number; turn: number } | { junction: number };
/** A road drawn by a pen from the start, north first: straights, bends and a turn at a junction. */
export function road(pieces: Piece[]) {
  let x = 0;
  let y = 0;
  let h = 0;
  const pts: [number, number][] = [[LNG0, LAT0]];
  const steps: object[] = [{ type: 'depart', modifier: null, exit: null, location: [LNG0, LAT0], name: '', ref: '', rotary: '', distance: 0, duration: 0 }];
  const at = () => [LNG0 + x / M_LNG, LAT0 + y / M_LAT] as [number, number];
  const step = (d: number) => {
    x += Math.sin((h * Math.PI) / 180) * d;
    y += Math.cos((h * Math.PI) / 180) * d;
    pts.push(at());
  };
  for (const p of pieces) {
    if ('straight' in p) for (let d = 0; d < p.straight; d += 10) step(10);
    else if ('radius' in p) {
      const arc = (Math.abs(p.turn) * Math.PI * p.radius) / 180;
      const n = Math.ceil(arc / 4);
      for (let i = 0; i < n; i++) {
        h += p.turn / n / 2;
        step(arc / n);
        h += p.turn / n / 2;
      }
    } else {
      steps.push({ type: 'turn', modifier: p.junction > 0 ? 'right' : 'left', exit: null, location: at(), name: 'Mill Lane', ref: '', rotary: '', distance: 0, duration: 0 });
      h += p.junction;
    }
  }
  steps.push({ type: 'arrive', modifier: null, exit: null, location: pts[pts.length - 1], name: '', ref: '', rotary: '', distance: 0, duration: 0 });
  return { coordinates: pts, steps };
}
