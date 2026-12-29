import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX, X } from 'lucide-react';
import { PageHeader, HeaderButton } from '@/components/PageHeader';
import { PixelLoader } from '@/components/PixelLoader';
import { SlidingPill } from '@/components/SlidingPill';
import { Button } from '@/components/ui/button';
import { PageTips } from '@/features/guide';
import { noteText } from '@/features/map/lib/pacenotes';
import { speak, stopSpeaking } from '@/features/map/lib/speech';
import { CornerDrawing, PacenoteDeck } from '@/features/pillion/components/PacenoteDeck';
import { useTrackStore } from '@/features/track';
import { LapMap } from '@/features/track/components/LapMap';
import { learnCircuit, learnSaved, ownLap, saveLearnt, useLearnt, type LapNote, type LearnTrack } from '@/features/track/lib/circuitNotes';
import { atClock, clockAt, lapClock, wrongAnswers } from '@/features/track/lib/circuitNotesMaths';
import { LIBRARY_ATTRIBUTION } from '@/features/track/lib/circuitLibrary';
import { useWakeLock } from '@/hooks/useWakeLock';
import { haptics } from '@/lib/haptics';
import { speedText } from '@/lib/units';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const PACES = [0.5, 1, 2];
/** How far before a corner the lap is put when it's chosen: enough to see it coming. */
const RUN_UP_M = 120;

const cornersOf = (n: LapNote) => (n.corners.length > 1 ? tr("Corners {0} to {1}", [n.first, n.first + n.corners.length - 1]) : tr("Corner {0}", [n.first]));

/**
 * Learn a circuit before a Track Day: its corners as pace note cards, played round a made-up lap (or
 * the rider's own best one) with the calls spoken, then a test of what comes next. `?track=` a saved
 * track, `?circuit=` one from the library. For the sofa and the paddock: nothing here runs on track.
 */
export default function TrackLearn() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { tracks, sessions } = useTrackStore();
  const circuitId = Number(params.get('circuit')) || null;
  const saved = tracks.find((t) => (circuitId ? t.osmId === circuitId : t.id === params.get('track')));
  const [track, setTrack] = useState<LearnTrack | null>(() => (saved ? learnSaved(saved) : null));
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'lap' | 'test'>('lap');

  useEffect(() => {
    if (track) return;
    if (!circuitId) return setFailed(true);
    let live = true;
    learnCircuit(circuitId)
      .then((t) => live && (t ? setTrack(t) : setFailed(true)))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
    // Once, as it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const learnt = useLearnt(track?.key ?? null);
  const own = useMemo(() => (track && saved ? ownLap(track.circuit, sessions, saved.id) : null), [track, saved, sessions]);
  const [voice, setVoice] = useState(true);

  return (
    <div className="h-dvh flex flex-col p-4 landscape:p-3 safe-top safe-bottom gap-3 overflow-hidden">
      <div className="shrink-0 flex flex-col short:flex-row short:items-center gap-3">
        <PageHeader
          title={track?.name ?? tr("Learn the track")}
          subtitle={learnt ? tr("Best test: {0} of {1}", [learnt.best, learnt.of]) : tr("Learn the track")}
          onBack={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/track'))}
          className="flex-1 min-w-0"
          right={
            <HeaderButton
              aria-label={voice ? tr("Mute the calls") : tr("Speak the calls")}
              onClick={() => {
                stopSpeaking();
                setVoice(!voice);
              }}
            >
              {voice ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </HeaderButton>
          }
        />
        {!!track?.notes.length && (
          <div role="tablist" className="relative grid grid-cols-2 rounded-2xl border border-border bg-card/50 p-1 shrink-0 short:w-72">
            <SlidingPill />
            {(['lap', 'test'] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                data-tip={t === 'test' ? 'learn-test' : undefined}
                className={cn('relative z-[1] h-10 short:h-9 rounded-xl text-sm font-semibold', tab === t ? 'text-accent-foreground' : 'text-muted-foreground')}
                onClick={() => {
                  stopSpeaking();
                  setTab(t);
                }}
              >
                {t === 'lap' ? tr("Pace notes") : tr("Test me")}
              </button>
            ))}
          </div>
        )}
      </div>
      {!track || !track.notes.length ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
          {track ? (
            <p className="text-sm max-w-xs">{tr("No corners to call here: this one's all flat out.")}</p>
          ) : failed ? (
            <p className="text-sm max-w-xs">{tr("Couldn't load this circuit. Check your connection.")}</p>
          ) : (
            <PixelLoader className="w-8 h-8 text-accent" />
          )}
        </div>
      ) : (
        <>
          <PageTips
            page="circuit-notes"
            tips={[
              { target: '[data-tip="learn-lap"]', text: tr("Play a lap: each card is thrown off as its corner goes by. Swipe one away, or tap a number on the map, to jump there.") },
              { target: '[data-tip="learn-test"]', text: tr("Think you know it? Test me asks what comes next, all the way round.") },
            ]}
          />
          {tab === 'lap' ? <Lap key={track.key} track={track} own={own} voice={voice} /> : <Test key={track.key} track={track} voice={voice} />}
          <p className="shrink-0 text-center text-[10px] text-muted-foreground/80 short:hidden">
            {track.started ? tr("Counted from the start line. The circuit's own corner numbers can differ.") : tr("Nobody has marked this start line yet, so corners count from where the map's drawing begins. Pick the track in Track Day to place it.")}
            {track.key.startsWith('osm:') && ` ${LIBRARY_ATTRIBUTION}`}
          </p>
        </>
      )}
    </div>
  );
}

const PANES = 'flex-1 min-h-0 flex flex-col landscape:flex-row gap-3';

function Lap({ track, own, voice }: { track: LearnTrack; own: ReturnType<typeof ownLap>; voice: boolean }) {
  const { circuit, notes } = track;
  const made = useMemo(() => lapClock(circuit), [circuit]);
  const [mine, setMine] = useState(false);
  const clock = mine && own ? own : made;
  const [playing, setPlaying] = useState(false);
  const [pace, setPace] = useState(1);
  const [{ along, speed }, setAt] = useState(() => ({ along: 0, speed: 0 }));
  // A step back, or over the line: the stack is dealt again rather than thrown.
  const [deal, setDeal] = useState(0);
  const alongRef = useRef(0);
  const go = (to: number, v = 0) => {
    alongRef.current = to;
    setAt({ along: to, speed: v });
  };
  // The phone is propped up and watched: the screen stays on while the lap plays.
  const { request, release } = useWakeLock();
  useEffect(() => {
    if (!playing) return;
    void request();
    return () => void release();
  }, [playing, request, release]);

  // Past the last corner the next one is the first, over the line.
  const passed = notes.findIndex((n) => n.end > along);
  const current = passed < 0 ? 0 : passed;
  const here = passed < 0 ? along - circuit.length : along;
  const lastRef = useRef(current);
  useEffect(() => {
    if (current < lastRef.current) setDeal((d) => d + 1);
    lastRef.current = current;
  }, [current]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    let t = clockAt(circuit, clock, alongRef.current);
    let put = alongRef.current;
    let shown = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      // Moved by a card thrown or a corner tapped: carry on from there.
      if (alongRef.current !== put) t = clockAt(circuit, clock, alongRef.current);
      t = (t + dt * pace) % clock.seconds;
      const at = atClock(circuit, clock, t);
      put = alongRef.current = at.along;
      // Ten times a second is all the cards and the map need.
      if (now - shown > 100) {
        shown = now;
        setAt(at);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, pace, clock, circuit]);

  // About five seconds before the corner, as a co-driver on a circuit would: they come thick and fast.
  const lead = Math.min(200, Math.max(25, speed * 5));
  const note = notes[current];
  const calling = playing && note.along - here <= lead;
  useEffect(() => {
    if (calling && voice) speak(note.text, { interrupt: true, radio: true });
  }, [calling, note, voice]);
  useEffect(() => stopSpeaking, []);

  const jump = (i: number) => {
    const k = (i + notes.length) % notes.length;
    haptics.light();
    const before = k ? notes[k - 1].end : 0;
    go(Math.max(before, notes[k].along - RUN_UP_M));
  };
  const slowest = own?.slowest[current];

  return (
    <div className={PANES}>
      <LapMap track={track} along={along} current={current} onPick={jump} className="basis-[34%] landscape:basis-1/2 min-h-0 shrink-0" />
      <div className="flex-1 min-h-0 min-w-0 flex flex-col gap-3 short:gap-2">
        <p className="shrink-0 flex items-baseline justify-between gap-2 text-xs">
          <span className="font-semibold">{cornersOf(note)}</span>
          {slowest != null && <span className="text-muted-foreground text-right">{tr("Your best lap: {0} at the slowest here", [speedText(slowest * 2.236936)])}</span>}
        </p>
        <div className="flex-1 min-h-0 pb-5">
          <PacenoteDeck
            key={deal}
            leaderName={null}
            data={{ status: 'ready', notes, along: here, current, speed, line: null }}
            lead={lead}
            onThrow={jump}
          />
        </div>
        <div className="shrink-0 flex items-center gap-2" data-tip="learn-lap">
          <Button variant="secondary" size="icon" className="h-12 w-12 shrink-0" aria-label={tr("Previous corner")} onClick={() => jump(current - 1)}>
            <SkipBack className="w-5 h-5" />
          </Button>
          <Button
            className="h-12 flex-1 gap-2 font-bold min-w-0"
            onClick={() => {
              if (playing) stopSpeaking();
              setPlaying(!playing);
            }}
          >
            {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />} {playing ? tr("Pause") : tr("Play a lap")}
          </Button>
          <Button variant="secondary" size="icon" className="h-12 w-12 shrink-0" aria-label={tr("Next corner")} onClick={() => jump(current + 1)}>
            <SkipForward className="w-5 h-5" />
          </Button>
          <Button variant="outline" className="h-12 w-14 shrink-0 font-mono px-0" aria-label={tr("Lap speed: {0}", [`${pace}×`])} onClick={() => setPace(PACES[(PACES.indexOf(pace) + 1) % PACES.length])}>
            {pace}×
          </Button>
        </div>
        {own && (
          <Button variant="ghost" className="shrink-0 h-10 short:h-9" aria-pressed={mine} onClick={() => setMine(!mine)}>
            {mine ? tr("Playing at your best lap's pace") : tr("Play at my best lap's pace")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** What comes after each corner, all the way round: three answers, the lap drawing itself as they're given. */
function Test({ track, voice }: { track: LearnTrack; voice: boolean }) {
  const { circuit, notes } = track;
  const [round, setRound] = useState(0);
  /** The question: what comes after note `q` (−1: the first one, from the start line). */
  const [q, setQ] = useState(-1);
  const [right, setRight] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const done = q + 1 >= notes.length;
  const next = notes[Math.min(q + 1, notes.length - 1)];
  const answers = useMemo(() => {
    const list = [{ text: next.text, right: true }, ...wrongAnswers(next.corners).map((c) => ({ text: noteText(c), right: false }))];
    // Shuffled anew each question and each go.
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [next, round]);

  const answer = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    if (answers[i].right) {
      haptics.success();
      setRight((r) => r + 1);
      if (q + 2 >= notes.length) saveLearnt(track.key, right + 1, notes.length);
    } else {
      haptics.error();
      if (q + 2 >= notes.length) saveLearnt(track.key, right, notes.length);
    }
    if (voice) speak(next.text, { interrupt: true, radio: true });
  };
  useEffect(() => {
    if (picked === null) return;
    const t = setTimeout(() => {
      setPicked(null);
      setQ((n) => n + 1);
    }, answers[picked].right ? 1300 : 2400);
    return () => clearTimeout(t);
  }, [picked, answers]);
  useEffect(() => stopSpeaking, []);

  const known = picked !== null || done ? q + 1 : q;
  const lit = Math.min(known, notes.length - 1);
  const far = done ? circuit.length : known < 0 ? Math.min(40, circuit.length / 30) : notes[known].end;
  return (
    <div className={PANES}>
      <LapMap track={track} along={done ? 0 : far} current={done ? -1 : lit} upTo={far} className="basis-[34%] landscape:basis-1/2 min-h-0 shrink-0" />
      {done ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 text-center overflow-y-auto">
          <p className="text-6xl short:text-5xl font-black font-mono text-accent">{tr("{0} of {1}", [right, notes.length])}</p>
          <p className="text-sm max-w-xs">
            {right === notes.length ? tr("Every one. You know this circuit.") : right * 4 >= notes.length * 3 ? tr("Nearly there. One more go should do it.") : tr("Play a few more laps, then try again.")}
          </p>
          <Button
            className="h-12 px-8 font-bold"
            onClick={() => {
              setRound(round + 1);
              setRight(0);
              setQ(-1);
            }}
          >
            {tr("Go again")}
          </Button>
        </div>
      ) : (
        <div className="flex-1 min-h-0 min-w-0 flex flex-col gap-3 short:gap-2">
          <div className="flex-1 min-h-0 rounded-3xl frost-accent border p-4 short:p-3 flex items-center gap-3">
            <div className="flex-1 min-w-0 space-y-1">
              <p className="text-xs text-muted-foreground">{tr("{0} of {1}", [q + 2, notes.length])}</p>
              {/* Once answered, the corner itself comes up with its call. */}
              <p className="text-xl short:text-lg font-bold leading-tight" aria-live="polite">
                {picked !== null ? next.text : q < 0 ? tr("Over the start line. What's first?") : tr("After {0}?", [notes[q].text])}
              </p>
              <p className="text-xs text-muted-foreground">{picked !== null ? cornersOf(next) : q >= 0 ? cornersOf(notes[q]) : null}</p>
            </div>
            {(picked !== null || q >= 0) && <CornerDrawing note={picked !== null ? next : notes[q]} className="h-full max-h-40 aspect-square max-w-[42%] shrink-0" />}
          </div>
          <div className="shrink-0 grid gap-2">
            {answers.map((a, i) => {
              const shown = picked !== null && (a.right || i === picked);
              return (
                <button
                  key={i}
                  type="button"
                  aria-disabled={picked !== null}
                  onClick={() => answer(i)}
                  className={cn(
                    'pressable min-h-[52px] short:min-h-[48px] rounded-2xl border px-4 py-2 flex items-center gap-2 text-left font-semibold leading-tight bg-card/60',
                    shown ? (a.right ? 'border-emerald-400 text-emerald-400' : 'border-destructive text-destructive') : 'border-border',
                    picked !== null && !shown && 'opacity-40',
                  )}
                >
                  <span className="flex-1 min-w-0">{a.text}</span>
                  {shown && (a.right ? <Check className="w-5 h-5 shrink-0" /> : <X className="w-5 h-5 shrink-0" />)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
