import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Copy, ExternalLink, FileText, Image as ImageIcon, RefreshCw, Tag, Trash2, X } from 'lucide-react';
import { QRCodeCanvas } from 'qrcode.react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { PixelLoader } from '@/components/PixelLoader';
import { DemoLockNote } from '@/components/DemoLock';
import { tr } from '@/lib/i18n';
import { haptics } from '@/lib/haptics';
import { demoBlocked } from '@/lib/demoGuard';
import { useDemoMode } from '@/lib/demoMode';
import { copyText } from '@/lib/errorLog';
import { isNativeApp } from '@/lib/platform';
import { shareFileNative } from '@/lib/nativeShare';
import { imageKind, isAndroid } from '@/lib/fileKind';
import { kmText } from '@/lib/units';
import { useHomeCountry } from '@/lib/riderCountry';
import { useSettings } from '@/features/settings';
import { serviceStatus, type Bike } from '@/features/garage';
import { ledgerCurrency, ledgerSums, moneyText, useLedger, vehicleLedger, type Part } from '@/features/garage/lib/ledger';
import { partStory, type StoryRide } from '@/features/garage/lib/partStory';
import { readStoryRides } from '@/features/garage/hooks/useStoryRides';
import { useOfficialChecks } from '@/features/garage/lib/officialChecks';
import { docsFor, useBinder } from '@/features/binder/lib/binderStore';
import { docName } from '@/features/binder/lib/kinds';
import { useInheritedLogs } from '@/features/logbook/lib/logbookStore';
import { passportFor } from '@/features/logbook/lib/passport';
import { MAX_DESCRIPTION, MAX_PHOTOS, PACK_BUDGET, type SaleChoices, type SalePackData } from '../lib/pack';
import { cleanPhoto, fitPhotos } from '../lib/photos';
import {
  choicesFor,
  markPackSold,
  myPackData,
  publishPack,
  refreshMyPacks,
  rememberChoices,
  renewPack,
  saleUrl,
  useSalePacks,
  withdrawPack,
} from '../lib/salePacks';

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * "Selling it?": the sale pack for one vehicle. With none yet, what goes in it
 * (photos, price, words, and a switch for each part of the record); with one,
 * its link and QR, the text for a classified ad, how often it's been seen, and
 * Update, Renew, Sold and Withdraw.
 */
export function SalePackSheet({
  open,
  onClose,
  bike,
  odometerKm,
  loggedKm,
  loggedRides,
}: {
  open: boolean;
  onClose: () => void;
  bike: Bike;
  odometerKm: number;
  loggedKm: number;
  loggedRides: number;
}) {
  const { enabled: demo } = useDemoMode();
  const { settings } = useSettings();
  const { packs } = useSalePacks();
  const pack = packs[bike.id];
  const [editing, setEditing] = useState(false);
  const [choices, setChoices] = useState<SaleChoices>(() => choicesFor(bike.id));
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState<null | 'publish' | 'sold' | 'renew' | 'withdraw' | 'load' | 'pdf'>(null);
  const [confirm, setConfirm] = useState<null | 'sold' | 'withdraw'>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);

  const logs = useInheritedLogs();
  const ledger = useLedger();
  const binder = useBinder();
  const checks = useOfficialChecks();
  const home = useHomeCountry();
  const inherited = logs[bike.id] ?? null;
  const check = checks[bike.id];
  const vLedger = vehicleLedger(ledger, bike.id);
  const currency = ledgerCurrency(ledger);
  const docs = docsFor(bike.id, binder.docs);
  const jobs = inherited?.jobs ?? [];

  useEffect(() => {
    if (!open) return;
    setChoices(choicesFor(bike.id));
    setEditing(false);
    setPhotos([]);
    void refreshMyPacks();
  }, [open, bike.id]);

  const set = (patch: Partial<SaleChoices>) => setChoices((c) => ({ ...c, ...patch }));

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_PHOTOS - photos.length;
    const picked: string[] = [];
    for (const f of Array.from(files).slice(0, room)) {
      if (!(await imageKind(f))) continue;
      try {
        picked.push(await cleanPhoto(f));
      } catch {
        /* not a picture this phone can read */
      }
    }
    if (picked.length < Math.min(room, files.length)) toast.error(tr("Some of those couldn't be read as photos."));
    setPhotos((p) => [...p, ...picked].slice(0, MAX_PHOTOS));
  };

  const country = check?.country ?? home ?? '';
  const build = (storyRides: StoryRide[]): SalePackData => {
    const price = parseFloat(choices.price.replace(',', '.'));
    const sums = ledgerSums(vLedger, currency);
    const storyOf = (p: Part) => {
      const s = partStory(p, vLedger.parts, storyRides, odometerKm);
      return { km: Math.round(s.km), corners: s.left + s.right, trackDays: s.trackDays };
    };
    return {
      v: 1,
      title: bike.name.slice(0, 80),
      makeModel: bike.makeModel?.slice(0, 80),
      kind: bike.kind,
      year: check?.vehicle.year ?? undefined,
      price: Number.isFinite(price) && price > 0 ? { amount: Math.round(price * 100) / 100, currency } : undefined,
      description: choices.description.trim().slice(0, MAX_DESCRIPTION) || undefined,
      picture: choices.garagePicture && bike.photos.hero && bike.photos.hero.length < 400_000 ? bike.photos.hero : undefined,
      photos,
      unit: settings.distanceUnit === 'km' ? 'km' : 'mi',
      odometerKm: Math.round(odometerKm),
      ownedSince: bike.createdAt,
      keepers: (inherited?.owners.length ?? 0) + 1,
      loggedKm: Math.round(loggedKm),
      loggedRides,
      passport: inherited?.passport ?? passportFor(bike.id),
      services: choices.services
        ? bike.maintenance.slice(0, 40).map((m) => ({
            name: m.name.slice(0, 60),
            lastAt: m.lastServiceAt,
            lastKm: Math.round(m.lastServiceKm),
            intervalKm: m.intervalKm,
            intervalMonths: m.intervalMonths,
            tone: serviceStatus(m, odometerKm).tone,
          }))
        : undefined,
      jobs: choices.jobs ? [...jobs].sort((a, b) => b.at - a.at).slice(0, 200).map((j) => ({ title: j.title.slice(0, 80), at: j.at, km: Math.round(j.km) })) : undefined,
      parts: choices.parts
        ? vLedger.parts.slice(0, 80).map((p) => ({ kind: p.kind, name: p.name.slice(0, 60), fittedAt: p.fittedAt, fittedKm: Math.round(p.fittedKm), replacedAt: p.replacedAt, replacedKm: p.replacedKm != null ? Math.round(p.replacedKm) : undefined, story: choices.partStories ? storyOf(p) : undefined }))
        : undefined,
      costs: choices.costs && sums.costSpent > 0 ? { currency, total: Math.round(sums.costSpent), byCategory: sums.byCategory.map((c) => ({ key: c.key, amount: Math.round(c.amount) })) } : undefined,
      documents: choices.documents ? docs.slice(0, 20).map((d) => ({ kind: d.kind, name: docName(d, country || null).slice(0, 60), expires: d.expires })) : undefined,
      official: country ? { country, plate: choices.plate && check?.plate ? check.plate.slice(0, 20) : undefined } : undefined,
      madeAt: Date.now(),
    };
  };

  const publish = async () => {
    if (demoBlocked()) return;
    setBusy('publish');
    try {
      const data = build(choices.parts && choices.partStories ? await readStoryRides(bike.id) : []);
      const rest = JSON.stringify({ ...data, photos: [] }).length;
      data.photos = await fitPhotos(photos, rest, PACK_BUDGET);
      rememberChoices(bike.id, choices);
      const res = await publishPack(bike.id, data);
      if (res === 'ok') {
        haptics.success();
        toast.success(pack?.status === 'live' ? tr("Sale pack updated") : tr("Sale pack published"));
        setEditing(false);
      } else {
        toast.error(
          res === 'too_big'
            ? tr("That's too much for one pack. Take a photo or two out.")
            : res === 'too_many'
              ? tr("You have five sale packs already. Withdraw one first.")
              : res === 'limited'
                ? tr("That's a lot of changes for one day. Try again tomorrow.")
                : tr("Couldn't publish it. Check your connection and try again."),
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const startUpdate = async () => {
    if (!pack) return;
    setBusy('load');
    const now = await myPackData(pack.id);
    setBusy(null);
    setPhotos(now?.photos ?? []);
    setEditing(true);
  };

  const adText = useMemo(() => {
    if (!pack) return '';
    const p = parseFloat(choices.price.replace(',', '.'));
    const lines = [
      Number.isFinite(p) && p > 0 ? tr("{0} for sale, {1}.", [bike.name, moneyText(p, currency)]) : tr("{0} for sale.", [bike.name]),
      tr("{0} on the clock.", [kmText(odometerKm)]),
      tr("Owned since {0}.", [new Date(bike.createdAt).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })]),
    ];
    if (jobs.length === 1) lines.push(tr("1 job on record in its logbook."));
    else if (jobs.length > 1) lines.push(tr("{0} jobs on record in its logbook.", [jobs.length]));
    lines.push(tr("Its full history: {0}", [saleUrl(pack.id)]));
    return lines.join(' ');
  }, [pack, choices.price, bike.name, bike.createdAt, currency, odometerKm, jobs.length]);

  const saveFile = async (blob: Blob, name: string) => {
    if (isNativeApp()) {
      await shareFileNative(name, blob, tr("Sale pack"));
      return;
    }
    const file = new File([blob], name, { type: blob.type });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: tr("Sale pack") });
        return;
      } catch {
        /* closed, or refused: download instead */
      }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const saveQr = async () => {
    const c = qrRef.current;
    if (!c || !pack) return;
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
    if (blob) await saveFile(blob, 'blacktop-sale-pack.png');
  };

  /** The pack as buyers see it, as a printable PDF. */
  const saveBrochure = async () => {
    if (!pack) return;
    setBusy('pdf');
    try {
      const data = await myPackData(pack.id);
      if (!data) {
        toast.error(tr("Couldn't reach Blacktop. Try again in a moment."));
        return;
      }
      const { makeBrochure } = await import('../lib/brochure');
      const { blob } = await makeBrochure(data, saleUrl(pack.id), qrRef.current);
      const slug = bike.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'vehicle';
      await saveFile(blob, `${slug}-for-sale.pdf`);
    } catch {
      toast.error(tr("Couldn't make the brochure"));
    } finally {
      setBusy(null);
    }
  };

  const copy = async (text: string, done: string) => {
    if (await copyText(text)) toast.success(done);
    else toast.error(tr("Couldn't copy it"));
  };

  const doConfirm = async () => {
    const what = confirm;
    setConfirm(null);
    if (!what || demoBlocked()) return;
    setBusy(what);
    const ok = what === 'sold' ? await markPackSold(bike.id) : await withdrawPack(bike.id);
    setBusy(null);
    if (!ok) toast.error(tr("Couldn't reach Blacktop. Try again in a moment."));
    else toast.success(what === 'sold' ? tr("Marked as sold") : tr("Sale pack withdrawn"));
  };

  const showBuilder = !pack || editing;
  const plate = check?.plate;

  const toggles: Array<{ key: keyof SaleChoices; label: string; hint: string; show: boolean }> = [
    { key: 'services', label: tr("Service history"), hint: tr("{0} services tracked", [bike.maintenance.length]), show: bike.maintenance.length > 0 },
    { key: 'jobs', label: tr("Job records"), hint: tr("{0} in the logbook", [jobs.length]), show: jobs.length > 0 },
    { key: 'parts', label: tr("Parts fitted"), hint: tr("{0} in the ledger", [vLedger.parts.length]), show: vLedger.parts.length > 0 },
    { key: 'partStories', label: tr("What the parts have done"), hint: tr("Distance, corners and track days for each"), show: vLedger.parts.length > 0 && choices.parts },
    { key: 'costs', label: tr("What it cost"), hint: tr("Totals by kind, no receipts"), show: vLedger.costs.length > 0 },
    { key: 'documents', label: tr("Documents"), hint: tr("Names and dates only, never numbers or photos"), show: docs.length > 0 },
    { key: 'plate', label: tr("Registration plate"), hint: plate ?? '', show: !!plate },
  ];

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Tag className="w-5 h-5 text-accent-2" /> {tr("Sale pack")}
            </DialogTitle>
            <DialogDescription>
              {showBuilder
                ? tr("A page about {0} for buyers to open from a link or a QR code, no app needed.", [bike.name])
                : pack?.status === 'sold'
                  ? tr("It says SOLD until {0}, then it's deleted.", [day(pack.expiresAt)])
                  : tr("Seen {0} times. Up until {1}.", [pack?.views ?? 0, day(pack?.expiresAt ?? Date.now())])}
            </DialogDescription>
          </DialogHeader>

          {showBuilder ? (
            <div className="space-y-4">
              {/* Photos */}
              <div>
                <p className="text-[12px] font-semibold mb-1.5">{tr("Photos")}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {choices.garagePicture && bike.photos.hero && (
                    <div className="relative shrink-0 w-24 h-[68px] rounded-md border border-border bg-black/40 overflow-hidden">
                      <img src={bike.photos.hero} alt="" className="w-full h-full object-contain [image-rendering:pixelated]" />
                    </div>
                  )}
                  {photos.map((p, i) => (
                    <div key={i} className="relative shrink-0">
                      <img src={p} alt="" className="w-24 h-[68px] rounded-md object-cover border border-border" />
                      <button
                        type="button"
                        aria-label={tr("Remove photo")}
                        onClick={() => setPhotos((all) => all.filter((_, j) => j !== i))}
                        className="glove-hit absolute -top-2 -right-2 w-6 h-6 rounded-md bg-background border border-border flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {photos.length < MAX_PHOTOS && (
                    <button
                      type="button"
                      onClick={() => fileRef.current?.click()}
                      className="shrink-0 w-24 h-[68px] rounded-md border-2 border-dashed border-border flex flex-col items-center justify-center gap-1 text-[11px] text-muted-foreground"
                    >
                      <Camera className="w-4 h-4 text-accent-2" />
                      {tr("Add a photo")}
                    </button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept={isAndroid() ? undefined : 'image/*'}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void addPhotos(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
                {bike.photos.hero && (
                  <label className="mt-2 flex items-center justify-between gap-3 text-[12.5px]">
                    <span>{tr("Its garage picture")}</span>
                    <Switch checked={choices.garagePicture} onCheckedChange={(v) => set({ garagePicture: v })} />
                  </label>
                )}
                <p className="mt-1 text-[11px] text-muted-foreground">{tr("Photos are redrawn before they go, so where and when they were taken stays with you.")}</p>
              </div>

              {/* Price and words */}
              <div className="grid grid-cols-[1fr_auto] items-center gap-2">
                <Input
                  inputMode="decimal"
                  placeholder={tr("Asking price (optional)")}
                  value={choices.price}
                  onChange={(e) => set({ price: e.target.value.replace(/[^\d.,]/g, '').slice(0, 12) })}
                />
                <span className="text-[13px] font-semibold text-muted-foreground">{currency}</span>
              </div>
              <Textarea
                rows={4}
                maxLength={MAX_DESCRIPTION}
                placeholder={tr("A few words for buyers: its condition, extras, why you're selling.")}
                value={choices.description}
                onChange={(e) => set({ description: e.target.value })}
              />

              {/* What goes in */}
              <div className="rounded-xl border border-border/60 divide-y divide-border/50">
                <div className="px-3 py-2.5 text-[12.5px]">
                  <p className="font-semibold">{tr("Always on it")}</p>
                  <p className="text-muted-foreground text-[11.5px]">{tr("The odometer, how long you've had it, how many keepers and the distance logged in Blacktop.")}</p>
                </div>
                {toggles.filter((t) => t.show).map((t) => (
                  <label key={t.key} className="flex items-center justify-between gap-3 px-3 py-2.5">
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold">{t.label}</span>
                      {t.hint && <span className="block text-[11.5px] text-muted-foreground truncate">{t.hint}</span>}
                    </span>
                    <Switch checked={!!choices[t.key]} onCheckedChange={(v) => set({ [t.key]: v } as Partial<SaleChoices>)} />
                  </label>
                ))}
              </div>
              <p className="text-[11.5px] text-muted-foreground">
                {tr("Never on it: your name, where you live, your rides, routes or speeds. Anyone with the link can see it, and it's deleted after 90 days unless you renew it.")}
              </p>

              {demo && <DemoLockNote />}
              <div className="flex gap-2">
                {editing && (
                  <Button variant="outline" className="flex-1" onClick={() => setEditing(false)}>
                    {tr("Cancel")}
                  </Button>
                )}
                <Button className="flex-1" disabled={demo || busy === 'publish'} onClick={() => void publish()}>
                  {busy === 'publish' ? <PixelLoader className="w-4 h-4" /> : pack?.status === 'live' ? tr("Update the page") : tr("Publish")}
                </Button>
              </div>
            </div>
          ) : (
            pack && (
              <div className="space-y-3">
                <div className="relative mx-auto w-fit rounded-xl bg-white p-3">
                  <QRCodeCanvas ref={qrRef} value={saleUrl(pack.id)} size={512} level="M" marginSize={2} style={{ width: 180, height: 180 }} />
                  {pack.status === 'sold' && (
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="-rotate-12 rounded-md border-4 border-[#c4312b] px-3 py-1 text-2xl font-black tracking-widest text-[#c4312b] bg-white/80">{tr("SOLD")}</span>
                    </span>
                  )}
                </div>
                <p className="text-center text-[11.5px] text-muted-foreground break-all">{saleUrl(pack.id)}</p>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="outline" onClick={() => void copy(saleUrl(pack.id), tr("Link copied"))}>
                    <Copy className="w-4 h-4" /> {tr("Copy link")}
                  </Button>
                  <Button variant="outline" onClick={() => void copy(adText, tr("Ad text copied"))}>
                    <Copy className="w-4 h-4" /> {tr("Copy ad text")}
                  </Button>
                  <Button variant="outline" onClick={() => void saveQr()}>
                    <ImageIcon className="w-4 h-4" /> {tr("Save QR picture")}
                  </Button>
                  <Button variant="outline" onClick={() => window.open(saleUrl(pack.id), '_blank', 'noopener')}>
                    <ExternalLink className="w-4 h-4" /> {tr("Open the page")}
                  </Button>
                </div>
                <Button variant="outline" className="w-full" disabled={busy != null} onClick={() => void saveBrochure()}>
                  {busy === 'pdf' ? <PixelLoader className="w-4 h-4" /> : <FileText className="w-4 h-4" />} {tr("Brochure to print (PDF)")}
                </Button>
                <p className="text-[11.5px] text-muted-foreground">{tr("Paste the ad text into your listing, put the QR picture with your photos, or print the brochure to leave with the vehicle.")}</p>
                {pack.status === 'live' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" disabled={busy != null} onClick={() => void startUpdate()}>
                      {busy === 'load' ? <PixelLoader className="w-4 h-4" /> : <RefreshCw className="w-4 h-4" />} {tr("Update")}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy != null}
                      onClick={async () => {
                        if (demoBlocked()) return;
                        setBusy('renew');
                        const ok = await renewPack(bike.id);
                        setBusy(null);
                        if (ok) toast.success(tr("Up for another 90 days"));
                        else toast.error(tr("Couldn't reach Blacktop. Try again in a moment."));
                      }}
                    >
                      {tr("Renew")}
                    </Button>
                    <Button className="col-span-2" disabled={busy != null} onClick={() => setConfirm('sold')}>
                      {tr("Mark as sold")}
                    </Button>
                  </div>
                )}
                <Button variant="ghost" className="w-full text-destructive" disabled={busy != null} onClick={() => setConfirm('withdraw')}>
                  <Trash2 className="w-4 h-4" /> {tr("Withdraw it now")}
                </Button>
              </div>
            )
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={confirm != null} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === 'sold' ? tr("Mark {0} as sold?", [bike.name]) : tr("Withdraw the sale pack?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {confirm === 'sold'
                ? tr("The page says SOLD for 14 days, then it's deleted. To give the new keeper its logbook, use Hand over.")
                : tr("The page is deleted straight away and the link stops working.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doConfirm()}>{confirm === 'sold' ? tr("Mark as sold") : tr("Withdraw")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
