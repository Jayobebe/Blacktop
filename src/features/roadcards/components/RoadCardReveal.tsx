import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { holdTips } from '@/features/guide/lib/guideStore';
import { useMapOverlay } from '@/features/map/hooks/useMapOverlay';
import { useReceiptFlight } from '@/features/ride/lib/receiptFlight';
import { useSettings } from '@/features/settings';
import { eventSound } from '@/lib/appSound';
import { haptics } from '@/lib/haptics';
import { isThermal } from '@/lib/thermal';
import { tr } from '@/lib/i18n';
import { ROADS, lookForRoads, markRoadShown, useRoadsHeld } from '../lib/roadCards';
import { RoadFlipCard } from './RoadCard';

/**
 * A road's card being earned: once the ride's receipt has flown into History, the card comes up over Home, turning,
 * and lands face up. Several at once (the first look through a phone's old rides) go one after another. Loaded after
 * launch by RoadCardHost, which also has it look through the rides (`turn` changes whenever they do).
 */
export default function RoadCardReveal({ turn: look }: { turn: number }) {
  useEffect(() => void lookForRoads(), [look]);
  const held = useRoadsHeld();
  const { settings } = useSettings();
  const { pathname } = useLocation();
  const flight = useReceiptFlight();
  const { isOpen: mapOpen } = useMapOverlay();
  const waiting = ROADS.filter((r) => held[r.id]?.at && !held[r.id].shown).sort((a, b) => held[a.id].at! - held[b.id].at!);
  const free = settings.collectiblesEnabled && pathname === '/' && !flight && !mapOpen && waiting.length > 0;
  // A moment after Home is itself again.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!free) return setReady(false);
    const release = holdTips();
    // Something else up (a question, tips under way) goes first.
    const t = window.setInterval(() => !document.querySelector('[role="dialog"], [role="alertdialog"]') && setReady(true), 1200);
    return () => {
      window.clearInterval(t);
      release();
    };
  }, [free]);
  return ready && free ? <Reveal ids={waiting.map((r) => r.id)} /> : null;
}

function Reveal({ ids }: { ids: string[] }) {
  const navigate = useNavigate();
  const held = useRoadsHeld();
  // As they stood when it opened: each is marked as it goes by.
  const [all] = useState(ids);
  const [i, setI] = useState(0);
  const still = isThermal() || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [turn, setTurn] = useState(0);
  const [up, setUp] = useState(still);
  const road = ROADS.find((r) => r.id === all[i])!;
  const done = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    done.current?.focus({ preventScroll: true });
    haptics.success?.();
    eventSound('whoosh');
    if (still) return;
    const a = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setUp(true);
        setTurn((t) => t + 720);
      }),
    );
    return () => cancelAnimationFrame(a);
  }, [i, still]);
  const next = () => {
    haptics.light();
    if (i + 1 >= all.length) return markRoadShown(all);
    setUp(still);
    window.setTimeout(() => setI(i + 1), still ? 0 : 260);
  };
  const vault = () => {
    markRoadShown(all);
    navigate(`/world?road=${road.id}`);
  };
  return createPortal(
    <div className="fixed inset-0 z-[9994] safe-frame overflow-y-auto bg-black/85 animate-fade-in" role="dialog" aria-modal="true" aria-label={tr("Road card earned")} data-no-pull onKeyDown={(e) => e.key === 'Escape' && next()}>
      <div className="min-h-full flex flex-col short:flex-row items-center justify-center gap-5 short:gap-8 p-4">
        <div className="short:order-2 text-center short:text-left max-w-[300px] short:mt-0 mt-auto">
          <p className="text-[11px] font-semibold uppercase tracking-widest text-accent">{tr("Road card earned")}</p>
          <h2 className="mt-1 text-2xl font-bold text-white [text-wrap:balance]">{tr("It's in your vault.")}</h2>
          {all.length > 1 && <p className="mt-1 text-xs font-mono text-white/60">{tr("{0} of {1}", [i + 1, all.length])}</p>}
          <div className="hidden short:flex flex-col gap-2 mt-5">
            <Buttons />
          </div>
        </div>
        <div
          className="w-[min(68vw,270px)] short:w-[min(34vw,calc(76dvh*5/7))] transition-[transform,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={up ? undefined : { transform: 'translateY(70vh) scale(0.7)', opacity: 0 }}
        >
          <RoadFlipCard road={road} held={held[road.id]} turn={turn} onTap={() => setTurn((t) => t + 180)} />
        </div>
        <div className="short:hidden w-full max-w-[300px] flex flex-col gap-2 mb-auto">
          <Buttons main />
        </div>
      </div>
    </div>,
    document.body,
  );
  function Buttons({ main }: { main?: boolean }) {
    return (
      <>
        <Button ref={main ? done : undefined} className="h-12 rounded-2xl" onClick={next}>
          {i + 1 < all.length ? tr("Next card") : tr("Done")}
        </Button>
        <Button variant="outline" className="h-12 rounded-2xl" onClick={vault}>
          {tr("See it in the vault")}
        </Button>
      </>
    );
  }
}
