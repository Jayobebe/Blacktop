import { useState } from 'react';
import { Copy, Eye, Heart, LifeBuoy, MapPin, MessageSquare, Send, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PixelLoader } from '@/components/PixelLoader';
import { useProfile } from '@/features/profile';
import { cleanPhone, emergencySmsHref } from '@/features/rescue';
import { shareText } from '@/features/map/lib/shareText';
import { useSettings } from '@/features/settings';
import { demoBlocked } from '@/lib/demoGuard';
import { copyText } from '@/lib/errorLog';
import { haptics } from '@/lib/haptics';
import { tr } from '@/lib/i18n';
import { isGoing } from '../lib/followMaths';
import { followUrl, openFollowSheet, sayArrived, startFollow, stopFollow, useFollow } from '../lib/followStore';

/** Makes the link, sends it, shows how many are watching, and stops it. */
export default function FollowSheet() {
  const { link, watching, sheet } = useFollow();
  const { settings } = useSettings();
  const { profile } = useProfile();
  const [busy, setBusy] = useState(false);
  const going = isGoing(link);
  const phone = cleanPhone(settings.emergencyContactPhone ?? '');
  const contact = settings.emergencyContactName?.trim();
  const url = link ? followUrl(link.id) : '';
  const name = profile.name?.trim();
  const message = name ? tr("Follow {0}'s ride live: {1}", [name, url]) : tr("Follow my ride live: {0}", [url]);

  const make = async () => {
    if (demoBlocked()) return;
    setBusy(true);
    const made = await startFollow();
    setBusy(false);
    if (made) haptics.success();
    else toast.error(tr("Couldn't make the link. Check your signal and try again."));
  };
  const stop = async () => {
    if (demoBlocked()) return;
    setBusy(true);
    const ok = await stopFollow();
    setBusy(false);
    if (ok) toast.success(tr("Link stopped. The page is gone."));
    else toast.error(tr("Couldn't stop it. Check your signal and try again."));
  };

  return (
    <Dialog open={sheet} onOpenChange={openFollowSheet}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{tr("Follow my ride")}</DialogTitle>
          <DialogDescription>{tr("A private link for family or friends. It opens a live map in any browser, with no app or account.")}</DialogDescription>
        </DialogHeader>

        {link?.status === 'help' && (
          <div className="rounded-2xl border border-[hsl(var(--burn))] p-3 space-y-2">
            <p className="text-sm font-semibold">{tr("Their page says you've called for help.")}</p>
            <Button variant="outline" className="w-full h-12" onClick={() => !demoBlocked() && sayArrived()}>
              {tr("Tell them I'm safe")}
            </Button>
          </div>
        )}

        {going ? (
          <>
            <p className="flex items-center gap-2 rounded-2xl bg-card/60 border border-border/40 px-3 py-3 text-sm" aria-live="polite">
              <Eye className="w-4 h-4 text-accent shrink-0" />
              {watching === 0 ? tr("The link is on. Nobody has it open right now.") : watching === 1 ? tr("1 person is watching") : tr("{0} people are watching", [watching])}
            </p>
            <div className="space-y-2">
              {phone && (
                <Button className="w-full h-12 gap-2" onClick={() => !demoBlocked() && (window.location.href = emergencySmsHref(phone, message))}>
                  <MessageSquare className="w-4 h-4 !text-accent-foreground" /> {contact ? tr("Text {0}", [contact]) : tr("Text emergency contact")}
                </Button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Button
                  variant={phone ? 'outline' : 'default'}
                  className="h-12 gap-2"
                  onClick={async () => {
                    if (demoBlocked()) return;
                    const r = await shareText(message);
                    if (r === 'copied') toast.success(tr("Link copied"));
                    else if (r === 'failed') toast.error(tr("Couldn't share the link"));
                  }}
                >
                  <Send className="w-4 h-4" /> {tr("Send link")}
                </Button>
                <Button
                  variant="outline"
                  className="h-12 gap-2"
                  onClick={async () => {
                    if (demoBlocked()) return;
                    if (await copyText(url)) toast.success(tr("Link copied"));
                    else toast.error(tr("Couldn't share the link"));
                  }}
                >
                  <Copy className="w-4 h-4" /> {tr("Copy link")}
                </Button>
              </div>
              <Button variant="ghost" className="w-full h-12 text-destructive" disabled={busy} onClick={() => void stop()}>
                {busy ? <PixelLoader className="w-4 h-4" /> : tr("Stop sharing")}
              </Button>
            </div>
          </>
        ) : (
          <Button className="w-full h-12 gap-2" disabled={busy} onClick={() => void make()}>
            {busy ? <PixelLoader className="w-4 h-4" /> : <Heart className="w-4 h-4 !text-accent-foreground" />} {tr("Make a link")}
          </Button>
        )}

        <ul className="space-y-2 text-xs text-muted-foreground">
          {(
            [
              [MapPin, tr("They see where you are, where you're heading and when you'll be there. Never your speed.")],
              [Eye, tr("Riders in your convoy show only if they've said yes.")],
              [LifeBuoy, tr("If you call for rescue, the page says so.")],
              [Timer, tr("It ends with your ride, or after 24 hours, or when you stop it. Where you've been isn't kept.")],
            ] as const
          ).map(([Icon, line]) => (
            <li key={line} className="flex items-start gap-2">
              <Icon className="w-3.5 h-3.5 mt-0.5 text-accent-2 shrink-0" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </DialogContent>
    </Dialog>
  );
}
