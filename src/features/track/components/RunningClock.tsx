import { useEffect, useRef } from 'react';
import { formatLap } from '../lib/timing';

const TICK_MS = 47;

/**
 * The lap clock, running. It writes its own text about twenty times a second,
 * so nothing round it is redrawn.
 */
export function RunningClock({ since, offset = 0, className }: { since: number | null; offset?: number; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    const draw = () => {
      if (ref.current) ref.current.textContent = since === null ? '0:00.000' : formatLap(Math.max(0, Date.now() + offset - since));
    };
    draw();
    if (since === null) return;
    const id = setInterval(draw, TICK_MS);
    return () => clearInterval(id);
  }, [since, offset]);
  return <p ref={ref} className={className} />;
}
