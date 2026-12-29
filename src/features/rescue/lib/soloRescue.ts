import { logActivity } from '@/features/calendar/lib/calendarStore';
import { announceSoloRescueToDiscord } from '@/features/integrations/discord';
import { notifyRescue } from '@/features/notifications';
import type { AppSettings } from '@/features/settings';
import { toast } from 'sonner';
import { tr } from '@/lib/i18n';
import { kmText } from '@/lib/units';
import { describeReach, rescueReach, type RescueReach } from './reach';
import { emergencyTextAction } from './emergencyText';
import { startRescueCall, stopRescueCall, type RescueCallState, type RescueWay } from './rescueCall';
import { rescuePosition } from './rescuePosition';

/** The push: one request reaches the convoy, the crews and riders nearby, whichever of them are asked for. */
export function pushWay(reach: Pick<RescueReach, 'crew' | 'nearbyKm'>, at: { lat: number; lng: number }, auto: boolean, convoyId: string | null = null): RescueWay {
  return {
    label: convoyId && reach.crew
      ? tr("your convoy's and crew's notifications")
      : reach.crew && reach.nearbyKm
        ? tr("your crew and riders within {0}", [kmText(reach.nearbyKm)])
        : reach.nearbyKm
          ? tr("riders within {0}", [kmText(reach.nearbyKm)])
          : reach.crew
            ? tr("your crew")
            : tr("your convoy's notifications"),
    send: async () => {
      const r = await notifyRescue({ ...at, auto, convoyId, crewCode: reach.crew ? undefined : null, nearbyKm: reach.nearbyKm });
      return r.failed ? 'failed' : r.sent ? 'sent' : 'nobody';
    },
  };
}

const TOAST = 'rescue-call';

/** Says what has really happened to a call, in one notice that changes as it does. */
export function sayRescueCall(s: RescueCallState, text: ReturnType<typeof emergencyTextAction>, stop?: () => void) {
  if (s.waiting.length) {
    toast.warning(s.sent.length ? tr("Rescue call sent to {0}", [describeReach(s.sent)]) : tr("Your rescue call hasn't gone yet"), {
      id: TOAST,
      description: s.sent.length
        ? tr("Still trying to reach {0}.", [describeReach(s.waiting)])
        : tr("No signal here. Blacktop keeps trying. A text can get through when nothing else does."),
      action: text,
      cancel: stop && !s.sent.length ? { label: tr("Stop trying"), onClick: stop } : undefined,
      duration: Infinity,
    });
    return;
  }
  if (s.sent.length) {
    toast.success(tr("Rescue call sent to {0}", [describeReach(s.sent)]), { id: TOAST, description: undefined, action: text, cancel: undefined, duration: text ? 15000 : 6000 });
    return;
  }
  toast.error(tr("Nobody to alert yet"), {
    id: TOAST,
    description: tr("Connect Discord in Settings, or ask your crew to turn on notifications."),
    action: text,
    cancel: undefined,
    duration: 15000,
  });
}

export const dismissRescueNotice = () => toast.dismiss(TOAST);

/**
 * A rescue call from a rider who isn't in a convoy (a solo ride, or Home with
 * no ride at all), from wherever the phone is: Discord when it's connected, a
 * push to their crew and, if they chose it, riders nearby (Settings → Safety).
 * It goes on trying until it has gone (lib/rescueCall); the emergency contact's
 * text is offered whatever happens. True once someone has been told.
 */
export async function sendSoloRescueHere(args: {
  settings: AppSettings;
  discordEnabled: boolean;
  riderName: string;
  auto?: boolean;
  /** Told where the call goes from, before it goes. */
  onPosition?: (at: { lat: number; lng: number }) => void;
}): Promise<boolean> {
  const { settings, discordEnabled, riderName, auto = false } = args;
  const at = await rescuePosition();
  const text = emergencyTextAction(settings, riderName, at);
  if (!at) {
    toast.error(tr("Could not get your location"), { id: TOAST, description: undefined, action: text, cancel: undefined, duration: 15000 });
    return false;
  }
  args.onPosition?.(at);
  toast.loading(tr("Sending…"), { id: TOAST, description: undefined, action: text, cancel: undefined });
  logActivity('rescue_sent');
  const reach = rescueReach(settings);
  const ways: RescueWay[] = [];
  if (reach.crew || reach.nearbyKm) ways.push(pushWay(reach, at, auto));
  if (discordEnabled && reach.discord) {
    ways.push({
      label: 'Discord',
      send: async () => {
        const r = await announceSoloRescueToDiscord({ riderName: riderName || 'Rider', ...at });
        return r.ok ? 'sent' : r.skipped ? 'nobody' : 'failed';
      },
    });
  }
  const say = (s: RescueCallState) => {
    // "Nobody to alert" only once everything has been tried.
    if (s.sent.length || s.settled) sayRescueCall(s, text);
  };
  const first = await startRescueCall(ways, say);
  if (!first.sent.length) {
    sayRescueCall(first, text, () => {
      stopRescueCall();
      dismissRescueNotice();
    });
  }
  return first.sent.length > 0;
}
