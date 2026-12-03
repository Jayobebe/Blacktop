import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ChevronRight, Globe2, Lock, Plus, UserRound } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';
import { useHomeCountry } from '@/lib/riderCountry';
import { useExperience } from '@/features/experience';
import { useBinder, docsFor, YOU, type BinderDoc } from '../lib/binderStore';
import { useDocPhotoUrls } from '../lib/binderPhotos';
import { kindInfo, docName, vehicleKinds, youKinds, type KindInfo } from '../lib/kinds';
import { lockBinder, reopenAfterPicker, setBinderHome, touchBinder, unlockBinder, useBinderOpen } from '../lib/unlock';
import { DocSheet, readDocDraft, type DocDraft } from './DocSheet';
import { AbroadSheet } from './AbroadSheet';
import { BinderCover } from './BinderCover';
import { BookShell, BOOK_MATERIALS } from '@/components/BookShell';
import { PageTips } from '@/features/guide';

const daysLeft = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  const now = new Date();
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 864e5);
};

/** How a date reads on a sleeve, and its colour (green, amber in the last 30 days, red once past). */
function expiryLine(day: string | undefined, lang: string): { text: string; tone: 'ok' | 'soon' | 'over' | 'none'; frac: number } {
  if (!day) return { text: '', tone: 'none', frac: 1 };
  const left = daysLeft(day);
  // The phone's own date order (as the register's dates beside it), whatever the app's language.
  void lang;
  const date = new Date(`${day}T12:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  if (left < 0) return { text: tr("Ran out {0}", [date]), tone: 'over', frac: 0 };
  if (left <= 30) return { text: left === 0 ? tr("Runs out today") : left === 1 ? tr("Runs out tomorrow") : tr("Runs out in {0} days", [left]), tone: 'soon', frac: left / 365 };
  return { text: tr("Until {0}", [date]), tone: 'ok', frac: Math.min(1, left / 365) };
}
const TONE = { ok: '#4cc38a', soon: '#f5b14a', over: '#f06a6a', none: 'rgba(43,33,24,0.25)' } as const;

/**
 * The Binder: a ring binder of plastic sleeves, one a document, each holding
 * the rider's own photo of it, its tab saying how long it has left. Shut, it's
 * the cover with a label and the pattern to open it; the dates stay readable
 * outside (they're on the calendar anyway). Open: this vehicle's sleeves, the
 * "You" divider and the rider's own, and the "Going abroad" divider. `bike`
 * left out shows the rider's own compartment alone (Settings → Safety).
 */
export function Binder({ bike, lang }: { bike?: { id: string; name: string }; lang: string }) {
  const open = useBinderOpen();
  const { docs } = useBinder();
  const exp = useExperience();
  const country = useHomeCountry();
  const [sheet, setSheet] = useState<{ owner: string; doc: BinderDoc | null; resume?: DocDraft } | null>(null);
  // A document left half-added when the phone dropped the app (its camera or picker): offered back once it's open.
  const offered = useRef(false);
  // Where this Binder lives, and back open after Android dropped the app for the camera (lib/pickerReturn).
  useEffect(() => {
    setBinderHome(bike ? `/garage?tab=binder&bike=${bike.id}` : '/binder');
    reopenAfterPicker();
  }, [bike?.id]);
  useEffect(() => {
    if (!open || offered.current) return;
    const kept = readDocDraft();
    const ownerHere = kept && (kept.draft.owner === YOU || kept.draft.owner === bike?.id);
    if (!kept || !ownerHere) return;
    offered.current = true;
    const doc = kept.editing ? (docs.find((d) => d.id === kept.draft.id) ?? null) : null;
    setSheet({ owner: kept.draft.owner, doc, resume: kept });
    toast(tr("Carrying on with the document you were adding."));
  }, [open, docs, bike?.id]);
  const [abroad, setAbroad] = useState(false);

  const mine = bike ? docsFor(bike.id, docs) : [];
  const you = docsFor(YOU, docs);
  const vKinds = useMemo(() => vehicleKinds(exp.motorised, country), [exp.motorised, country]);
  const yKinds = useMemo(() => youKinds(exp.motorised), [exp.motorised]);
  const due = [...mine, ...you].filter((d) => d.expires && daysLeft(d.expires) <= 30).length;

  const all = [...mine, ...you];
  const tabs = [...new Set(all.map((d) => kindInfo(d.kind, country).color))];
  return (
    <BookShell
      open={open}
      title={bike ? bike.name : tr("Your documents")}
      subtitle={tr("Binder")}
      material={BOOK_MATERIALS.binder}
      onClose={() => lockBinder()}
      closeIcon={<Lock className="w-3.5 h-3.5" />}
      cover={
        <BinderCover
          label={bike?.name ?? tr("You")}
          tabs={tabs}
          onOpen={() => {
            haptics.light();
            void unlockBinder();
          }}
        />
      }
      caption={
        <>
          <p>
            {all.length === 0
              ? tr("Your documents, each in its own sleeve, locked with your pattern.")
              : due > 0
                ? tr("{0} documents · {1} running out soon", [all.length, due])
                : all.length === 1
                  ? tr("1 document")
                  : tr("{0} documents", [all.length])}
          </p>
          <p className="mt-0.5 inline-flex items-center gap-1">
            <Lock className="w-3 h-3" />
            {tr("Tap the binder and draw your pattern to open it")}
          </p>
        </>
      }
    >
      {/* First-time tips for what's inside, once it's unlocked. */}
      <PageTips
        page="binder-inside"
        when={open}
        tips={[
          { target: '[data-tip="binder-add"]', text: tr("Each document gets its own sleeve: photos of it, and the date it runs out for your calendar.") },
          { target: '[data-tip="binder-you"]', text: tr("Your own documents sit under the vehicle's: licence, breakdown cover, ID. They're in every vehicle's binder.") },
          { target: '[data-tip="binder-abroad"]', text: tr("Riding abroad? What to carry and what each country asks, ticked where your binder already has it.") },
        ]}
      />
      <div className="relative min-h-full" onPointerDownCapture={touchBinder}>
        {/* The rings. */}
        <div className="absolute inset-y-0 left-0 w-7 rounded-l-lg bg-black/30 border-r border-white/[0.06]" aria-hidden>
          {[12, 50, 88].map((top) => (
            <span
              key={top}
              className="absolute left-[9px] w-[26px] h-[14px] rounded-full border-[3px] border-zinc-300/90 shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
              style={{ top: `calc(${top}% - 7px)` }}
            />
          ))}
        </div>
        <div className="pl-10 pr-1 py-1 space-y-2.5">
          {bike && (
            <>
              {mine.map((d) => (
                <Sleeve key={d.id} doc={d} info={kindInfo(d.kind, country)} name={docName(d, country)} lang={lang} onOpen={() => setSheet({ owner: bike.id, doc: d })} />
              ))}
              <div data-tip="binder-add">
                <AddSleeve onClick={() => setSheet({ owner: bike.id, doc: null })} label={mine.length ? tr("Add a document") : tr("Add this vehicle's first document")} />
              </div>
              <div data-tip="binder-you">
                <Divider icon={UserRound} label={tr("You")} sub={tr("Your licence, cover and ID")} />
              </div>
            </>
          )}
          {you.map((d) => (
            <Sleeve key={d.id} doc={d} info={kindInfo(d.kind, country)} name={docName(d, country)} lang={lang} onOpen={() => setSheet({ owner: YOU, doc: d })} />
          ))}
          <AddSleeve onClick={() => setSheet({ owner: YOU, doc: null })} label={tr("Add your licence, cover or ID")} />

          {exp.motorised && (
            <button type="button" data-tip="binder-abroad" onClick={() => setAbroad(true)} className="pressable w-full">
              <Divider icon={Globe2} label={tr("Going abroad")} sub={tr("What to carry and what each country asks")} chevron />
            </button>
          )}
        </div>
      </div>

      <DocSheet
        open={!!sheet}
        onClose={() => setSheet(null)}
        owner={sheet?.owner ?? YOU}
        kinds={sheet?.owner === YOU ? yKinds : vKinds}
        doc={sheet?.doc ?? null}
        resume={sheet?.resume ?? null}
      />
      <AbroadSheet open={abroad} onClose={() => setAbroad(false)} owners={bike ? [bike.id, YOU] : [YOU]} lang={lang} />
    </BookShell>
  );
}

/** A plastic sleeve: tinted, glossy, the paper insert with the photo inside; its tab with the expiry bar. */
function Sleeve({ doc, info, name, lang, onOpen }: { doc: BinderDoc; info: KindInfo; name: string; lang: string; onOpen: () => void }) {
  const urls = useDocPhotoUrls(doc.photos.slice(0, 1));
  const photo = doc.photos[0] ? urls[doc.photos[0]] : undefined;
  const e = expiryLine(doc.expires, lang);
  return (
    <button
      type="button"
      onClick={() => {
        haptics.tick();
        onOpen();
      }}
      className="pressable relative block w-full text-left pt-3"
    >
      {/* The tab, sticking up at the sleeve's right: its icon and the time left as a bar. */}
      <span className="absolute top-0 right-3 h-6 px-2 rounded-t-md flex items-center gap-1.5" style={{ background: info.color }}>
        <info.icon className="w-3.5 h-3.5 text-black/75" />
        <span className="w-10 h-1.5 rounded-full bg-black/25 overflow-hidden">
          <span className="block h-full rounded-full" style={{ width: `${Math.max(6, e.frac * 100)}%`, background: e.tone === 'none' ? 'rgba(0,0,0,0.35)' : TONE[e.tone] }} />
        </span>
      </span>
      <span
        className="relative block rounded-lg p-[5px] border"
        style={{
          background: `color-mix(in srgb, ${info.color} 34%, rgba(255,255,255,0.06))`,
          borderColor: `color-mix(in srgb, ${info.color} 60%, white 10%)`,
        }}
      >
        <span className="flex items-stretch gap-2.5 rounded-[5px] bg-[#f6eed9] p-2 text-[#2b2118]">
          <span className="shrink-0 w-[76px] h-[54px] rounded-[3px] border-[3px] border-white bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] overflow-hidden flex items-center justify-center">
            {photo ? <img src={photo} alt="" className="w-full h-full object-cover" /> : <info.icon className="w-6 h-6" style={{ color: info.color }} strokeWidth={1.5} />}
          </span>
          <span className="flex-1 min-w-0 flex flex-col justify-center">
            <span className="text-[13px] font-bold leading-tight line-clamp-2">{name}</span>
            {(doc.title && doc.kind !== 'other') || doc.ref ? (
              <span className="text-[10.5px] font-mono text-[#2b2118]/70 truncate">{[doc.kind !== 'other' ? doc.title : null, doc.ref].filter(Boolean).join(' · ')}</span>
            ) : null}
            {e.text && <span className="text-[11px] font-semibold mt-0.5" style={{ color: e.tone === 'none' ? 'rgba(43,33,24,0.55)' : e.tone === 'ok' ? '#2f7d52' : e.tone === 'soon' ? '#a56a07' : '#b3261e' }}>
              {e.text}
            </span>}
          </span>
        </span>
        {/* The sleeve's gloss. */}
        <span className="pointer-events-none absolute inset-0 rounded-lg bg-[linear-gradient(115deg,rgba(255,255,255,0.22)_0%,transparent_38%,transparent_70%,rgba(255,255,255,0.08)_100%)]" aria-hidden />
      </span>
    </button>
  );
}

function AddSleeve({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable w-full min-h-[52px] rounded-lg border-2 border-dashed border-white/20 text-[13px] font-semibold text-white/70 flex items-center justify-center gap-2"
    >
      <Plus className="w-4 h-4 text-accent" />
      {label}
    </button>
  );
}

/** An index divider: a card the width of the sleeves with its own tab on the left. */
function Divider({ icon: Icon, label, sub, chevron }: { icon: typeof Lock; label: string; sub?: string; chevron?: boolean }) {
  return (
    <span className="relative block pt-3 text-left">
      <span className="absolute top-0 left-3 h-5 px-2.5 rounded-t-md bg-[#d9c9a3] text-[10px] font-black uppercase tracking-[0.18em] text-[#2b2118] flex items-center">{label}</span>
      <span className="flex items-center gap-2.5 rounded-lg bg-[#d9c9a3] px-3 py-2.5 text-[#2b2118] min-h-[48px]">
        <Icon className="w-4 h-4 shrink-0" />
        <span className="flex-1 min-w-0 text-[12px] font-semibold leading-snug">{sub ?? label}</span>
        {chevron && <ChevronRight className="w-4 h-4 shrink-0" />}
      </span>
    </span>
  );
}
