import { useEffect, useRef, useState } from 'react';
import { Camera, Phone, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { tr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { imageKind, isAndroid } from '@/lib/fileKind';
import { demoBlocked } from '@/lib/demoGuard';
import { isDemoModeActive } from '@/lib/demoMode';
import { haptics } from '@/lib/haptics';
import { putDoc, removeDoc, newDocId, type BinderDoc, type DocKind } from '../lib/binderStore';
import { addDocPhoto, deleteDocPhotos, useDocPhotoUrls } from '../lib/binderPhotos';
import { holdBinderForPicker, releaseBinderPicker, touchBinder } from '../lib/unlock';
import type { KindInfo } from '../lib/kinds';

const MAX_PHOTOS = 4;

/**
 * A document being added or changed, kept as it's filled in: if the phone's
 * camera or picker makes Android drop the app (it reloads to Home), the Binder
 * offers it back the next time it's opened. Cleared on Save and on closing.
 */
const DRAFT_KEY = 'blacktop_binder_draft';
export interface DocDraft {
  draft: BinderDoc;
  /** Photos added since the sheet opened (deleted if it's then closed unsaved). */
  added: string[];
  /** Editing a sleeve already filed (else a new one). */
  editing: boolean;
}
export function readDocDraft(): DocDraft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') as DocDraft | null;
    return d?.draft?.id && Array.isArray(d.draft.photos) ? d : null;
  } catch {
    return null;
  }
}
export function clearDocDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* nothing kept */
  }
}
function keepDocDraft(d: DocDraft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  } catch {
    /* full: nothing kept */
  }
}

/**
 * One document: adding it (pick the kind, then fill in), or opening a sleeve
 * (its photos large, its details, Call for a number on it, Remove). Photos are
 * the rider's own pictures of the document, front and back.
 */
export function DocSheet({
  open,
  onClose,
  owner,
  kinds,
  doc,
  resume,
}: {
  open: boolean;
  onClose: () => void;
  owner: string;
  kinds: KindInfo[];
  doc: BinderDoc | null;
  /** A draft kept from before the app was dropped, to carry on with. */
  resume?: DocDraft | null;
}) {
  const [kind, setKind] = useState<DocKind | null>(doc?.kind ?? null);
  const [draft, setDraft] = useState<BinderDoc | null>(doc);
  const [big, setBig] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const urls = useDocPhotoUrls(draft?.photos ?? []);
  // Photos added while adding a document that then isn't saved go again.
  const added = useRef<string[]>([]);

  useEffect(() => {
    if (!open) return;
    if (resume) {
      setKind(resume.draft.kind);
      setDraft({ ...resume.draft });
      added.current = [...resume.added];
      return;
    }
    setKind(doc?.kind ?? null);
    setDraft(doc ? { ...doc } : null);
    added.current = [];
  }, [open, doc, resume]);

  // Kept as it's filled in (never in demo mode, where nothing is saved).
  useEffect(() => {
    if (open && draft && !isDemoModeActive()) keepDocDraft({ draft, added: added.current, editing: !!doc });
  }, [open, draft, doc]);

  const info = kinds.find((k) => k.kind === kind) ?? null;
  const pick = (k: KindInfo) => {
    setKind(k.kind);
    setDraft({ id: newDocId(), owner, kind: k.kind, photos: [], addedAt: Date.now() });
  };
  const set = (patch: Partial<BinderDoc>) => {
    touchBinder();
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const addPhotos = async (files: File[]) => {
    if (!files.length || !draft || demoBlocked()) return;
    for (const f of files.slice(0, MAX_PHOTOS - draft.photos.length)) {
      if (!(await imageKind(f))) {
        toast.error(tr("That isn't a picture."));
        continue;
      }
      try {
        const id = await addDocPhoto(f);
        added.current.push(id);
        setDraft((d) => (d ? { ...d, photos: [...d.photos, id] } : d));
      } catch {
        toast.error(tr("Couldn't keep that photo. Is the phone full?"));
      }
    }
  };

  const close = (saved: boolean) => {
    clearDocDraft();
    if (!saved && added.current.length) void deleteDocPhotos(added.current);
    added.current = [];
    onClose();
  };

  const save = () => {
    if (!draft) return;
    if (demoBlocked()) return;
    const was = doc?.photos ?? [];
    void deleteDocPhotos(was.filter((p) => !draft.photos.includes(p)));
    putDoc(draft);
    clearDocDraft();
    haptics.medium();
    toast.success(doc ? tr("Saved") : tr("Filed in your Binder"));
    added.current = [];
    onClose();
  };

  const remove = () => {
    if (!doc || demoBlocked()) return;
    clearDocDraft();
    void deleteDocPhotos(removeDoc(doc.id));
    toast.success(tr("Taken out of your Binder"));
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close(false)}>
      <DialogContent className="max-w-md" onPointerDownCapture={touchBinder}>
        <DialogHeader>
          <DialogTitle>{doc ? (info?.name ?? tr("Document")) : kind ? info?.name : tr("Add a document")}</DialogTitle>
        </DialogHeader>

        {!kind || !draft ? (
          <div className="grid grid-cols-2 gap-2">
            {kinds.map((k) => (
              <button
                key={k.kind}
                type="button"
                onClick={() => pick(k)}
                className="pressable min-h-[64px] rounded-xl border border-border/60 bg-card/50 px-3 py-2.5 flex items-center gap-2.5 text-left"
              >
                <span className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center" style={{ background: `color-mix(in srgb, ${k.color} 22%, transparent)` }}>
                  <k.icon className="w-[18px] h-[18px]" style={{ color: k.color }} />
                </span>
                <span className="text-[13px] font-semibold leading-tight">{k.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-3">
            {/* The photos: the document itself, front and back. */}
            <div className="flex gap-2 overflow-x-auto pb-1">
              {draft.photos.map((p) => (
                <div key={p} className="relative shrink-0">
                  <button type="button" onClick={() => setBig(p)} className="block w-24 h-[68px] rounded-md overflow-hidden border-[3px] border-white bg-white shadow-md">
                    {urls[p] && <img src={urls[p]} alt="" className="w-full h-full object-cover" />}
                  </button>
                  <button
                    type="button"
                    aria-label={tr("Remove photo")}
                    onClick={() => set({ photos: draft.photos.filter((x) => x !== p) })}
                    className="glove-hit absolute -top-2 -right-2 w-6 h-6 rounded-md bg-background border border-border flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              {draft.photos.length < MAX_PHOTOS && (
                <button
                  type="button"
                  onClick={() => {
                    holdBinderForPicker();
                    fileRef.current?.click();
                  }}
                  className="shrink-0 w-24 h-[68px] rounded-md border-2 border-dashed border-border flex flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground"
                >
                  <Camera className="w-4 h-4 text-accent" />
                  {draft.photos.length ? tr("Another side") : tr("Add a photo")}
                </button>
              )}
              <input
                ref={fileRef}
                type="file"
                accept={isAndroid() ? undefined : 'image/*'}
                multiple
                className="hidden"
                onChange={(e) => {
                  releaseBinderPicker();
                  // Taken out before the input is cleared, which empties its list.
                  const files = Array.from(e.target.files ?? []);
                  e.target.value = '';
                  void addPhotos(files);
                }}
              />
            </div>
            <p className="text-[11px] text-muted-foreground -mt-1">{tr("Photos stay on this phone. They never go in a backup.")}</p>

            {(kind === 'other' || info?.titleLabel) && (
              <Field label={kind === 'other' ? tr("What is it?") : info!.titleLabel!}>
                <Input value={draft.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
              </Field>
            )}
            <Field label={tr("Number")}>
              <Input value={draft.ref ?? ''} onChange={(e) => set({ ref: e.target.value })} placeholder={tr("Policy, licence or membership number")} />
            </Field>
            {info?.phone && (
              <Field label={tr("Phone number")}>
                <div className="flex gap-2">
                  <Input type="tel" inputMode="tel" value={draft.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} />
                  {draft.phone && (
                    <Button asChild variant="outline" className="shrink-0 gap-1.5">
                      <a href={`tel:${draft.phone.replace(/[^\d+]/g, '')}`}>
                        <Phone className="w-4 h-4" />
                        {tr("Call")}
                      </a>
                    </Button>
                  )}
                </div>
              </Field>
            )}
            {info?.dated && (
              <Field label={tr("Runs out on")}>
                <Input type="date" value={draft.expires ?? ''} onChange={(e) => set({ expires: e.target.value || undefined })} />
                <p className="mt-1 text-[11px] text-muted-foreground">{tr("It goes on your calendar, with reminders a month, a week and a day before.")}</p>
              </Field>
            )}
            <Field label={tr("Note")}>
              <Input value={draft.note ?? ''} onChange={(e) => set({ note: e.target.value })} />
            </Field>

            <div className={cn('flex gap-2 pt-1', doc ? 'justify-between' : 'justify-end')}>
              {doc && (
                <Button variant="ghost" className="text-destructive gap-1.5" onClick={remove}>
                  <Trash2 className="w-4 h-4" />
                  {tr("Take out")}
                </Button>
              )}
              <Button onClick={save}>{doc ? tr("Save") : tr("File it")}</Button>
            </div>
          </div>
        )}

        {big && urls[big] && (
          <button
            type="button"
            onClick={() => setBig(null)}
            aria-label={tr("Close")}
            className="fixed inset-0 z-[10002] bg-black/90 safe-frame flex items-center justify-center p-3"
          >
            <img src={urls[big]} alt="" className="max-w-full max-h-full object-contain rounded-md" />
          </button>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs text-muted-foreground mb-1">{label}</span>
      {children}
    </label>
  );
}
