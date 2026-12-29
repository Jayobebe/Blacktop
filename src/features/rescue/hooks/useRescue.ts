import { logActivity } from '@/features/calendar/lib/calendarStore';
import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { convoyChannel } from '@/lib/convoyChannel';
import { toast } from 'sonner';
import { announceRescueToDiscord } from '@/features/integrations/discord';
import { notifyRescueCancel } from '@/features/notifications';
import { useSettings } from '@/features/settings';
import { setRescueTarget, clearRescueTarget, registerRescueControls, clearRescueControls } from '../lib/rescueBridge';
import { rescueReach } from '../lib/reach';
import { emergencyTextAction } from '../lib/emergencyText';
import { startRescueCall, stopRescueCall, type RescueWay } from '../lib/rescueCall';
import { rescuePosition } from '../lib/rescuePosition';
import { dismissRescueNotice, pushWay, sayRescueCall } from '../lib/soloRescue';
import { tr } from '@/lib/i18n';
import { notify } from '@/lib/inbox';
import { medicalForRescue, receivedMedical, type MedicalFacts } from '../lib/medicalId';

export interface RescueRequest {
  id: string;
  userId: string;
  userName: string;
  lat: number;
  lng: number;
  timestamp: number;
  /** The rider's Medical ID, when they chose to send it with rescue calls (convoy channel only, never stored). */
  medical?: MedicalFacts | null;
  /** The caller wants it on Discord: the leader's phone posts it to the leader's own channel. */
  discord?: boolean;
}

// Minimum gap between rescue requests from the same device. Prevents a member
// from hammering the convoy's alert panels and Discord webhook by repeatedly
// tapping the rescue button or via a script.
const RESCUE_COOLDOWN_MS = 30_000; // 30 seconds

export function useRescue(convoyId: string | null, isLeader: boolean, userId: string | null, userName: string | null) {
  // Who a rescue call reaches (Settings → Safety), read at send time.
  const { settings } = useSettings();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const reachRef = useRef(rescueReach(settings));
  reachRef.current = rescueReach(settings);
  const leaderRef = useRef(isLeader);
  leaderRef.current = isLeader;
  const lastCallRef = useRef<{ lat: number; lng: number } | null>(null);
  const [rescueRequests, setRescueRequests] = useState<RescueRequest[]>([]);
  const [hasPendingRescue, setHasPendingRescue] = useState(false);
  // For the rider in distress: names of convoy members who've said they're coming.
  const [responders, setResponders] = useState<string[]>([]);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const lastRescueSentAtRef = useRef<number>(0);
  /** This rider's own call, while it's out: said again to any phone that asks. */
  const mineRef = useRef<RescueRequest | null>(null);
  /** Calls this phone has already shown: hearing one again changes nothing. */
  const seenRef = useRef(new Set<string>());

  /** This rider's call is over (the leader has it in hand, or it was called off). */
  const closeMineRef = useRef(() => {});
  closeMineRef.current = () => {
    mineRef.current = null;
    stopRescueCall();
    dismissRescueNotice();
    setHasPendingRescue(false);
    setResponders([]);
  };

  useEffect(() => {
    if (!convoyId) return;

    const channel = convoyChannel(`rescue-${convoyId}`, { broadcast: { ack: true } }); // `ack`: the server says it has it, so "sent" is true
    channelRef.current = channel;

    channel
      .on('broadcast', { event: 'rescue_request' }, async (payload) => {
        const request = { ...(payload.payload as RescueRequest) };
        if (request.userId === userId || seenRef.current.has(request.id)) return;
        // Only the known fields, as text: it came from another phone.
        request.medical = receivedMedical(request.medical);

        // Verify sender is actually in this convoy before surfacing anything.
        // Realtime broadcast channels are open to any authenticated user who knows
        // the channel name, so we must check membership server-side.
        const { data: member, error } = await supabase
          .from('convoy_members')
          .select('user_id')
          .eq('convoy_id', convoyId)
          .eq('user_id', request.userId)
          .maybeSingle();
        // Only a clear no drops it: on weak signal the question can fail, and the channel is members-only already.
        if (!member && !error) return;
        if (seenRef.current.has(request.id)) return;
        seenRef.current.add(request.id);

        // Everyone in the convoy gets the rescue location so the Blacktop map
        // can draw a secondary (glowing orange) rescue route on top of the
        // existing route/waypoints.
        setRescueTarget({
          userId: request.userId,
          userName: request.userName,
          lat: request.lat,
          lng: request.lng,
        });

        // Every member is alerted, not just the leader — whoever is closest
        // can turn back.
        setRescueRequests(prev => {
          // Avoid duplicates
          if (prev.some(r => r.userId === request.userId)) {
            return prev.map(r => r.userId === request.userId ? request : r);
          }
          return [...prev, request];
        });
        if (leaderRef.current && request.discord === true && reachRef.current.discord) {
          void announceRescueToDiscord({ convoyId, riderName: String(request.userName), lat: Number(request.lat), lng: Number(request.lng) });
        }
        toast.warning(tr("{0} needs rescue!", [request.userName]), {
          duration: 10000,
        });
        notify({ kind: 'rescue', title: tr("{0} needs rescue!", [request.userName]) });
      })
      // A phone that has just joined, or come back into signal, asks if anyone needs help: calls aren't
      // kept anywhere, so one sent while it was away would never have reached it.
      .on('broadcast', { event: 'rescue_ask' }, () => {
        if (mineRef.current) void channel.send({ type: 'broadcast', event: 'rescue_request', payload: mineRef.current });
      })
      // Any member (not just the leader) can answer a rescue card. The rider in
      // distress is told who's coming; everyone else sees who's already on it,
      // and the rescue route stays up so more riders can still turn back.
      .on('broadcast', { event: 'rescue_responding' }, (payload) => {
        const { riderUserId, riderName, responderId, responderName } = payload.payload as {
          riderUserId: string;
          riderName: string;
          responderId: string;
          responderName: string;
        };
        if (responderId === userId) return;
        if (riderUserId === userId) {
          setResponders((prev) => (prev.includes(responderName) ? prev : [...prev, responderName]));
          toast.success(tr("{0} is on the way to you", [responderName]), { duration: 15000 });
          notify({ kind: 'rescue', title: tr("{0} is on the way to you", [responderName]) });
          return;
        }
        toast(tr("{0} is heading to {1}", [responderName, riderName]), { duration: 6000 });
        notify({ kind: 'rescue', title: tr("{0} is heading to {1}", [responderName, riderName]) });
      })
      .on('broadcast', { event: 'rescue_acknowledged' }, (payload) => {
        const { requestId, riderUserId, riderName, responderName } = payload.payload as {
          requestId: string;
          byLeader: boolean;
          riderUserId?: string;
          riderName?: string;
          responderName?: string;
        };
        clearRescueTarget(riderUserId);
        
        if (riderUserId === userId) {
          // The rider in trouble: their rescue was acknowledged
          closeMineRef.current();
          toast.success(tr("Help is on the way! {0} added your location as a waypoint.", [responderName ?? 'Your leader']), { duration: 15000 });
          return;
        }

        // Everyone else: the leader has it in hand, so drop the alert
        setRescueRequests(prev => prev.filter(r => r.id !== requestId && r.userId !== riderUserId));
        if (riderName) {
          toast.success(tr("Rescue waypoint added for {0}", [riderName]));
        }
      })
      .on('broadcast', { event: 'rescue_dismissed' }, (payload) => {
        const { requestId, riderUserId } = payload.payload as { requestId: string; riderUserId?: string };
        clearRescueTarget(riderUserId);

        if (riderUserId === userId) {
          closeMineRef.current();
        }
        setRescueRequests(prev => prev.filter(r => r.id !== requestId && (!riderUserId || r.userId !== riderUserId)));
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') void channel.send({ type: 'broadcast', event: 'rescue_ask', payload: {} });
      });

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
      mineRef.current = null;
      clearRescueTarget();
    };
  }, [convoyId, userId]);

  const sendRescueRequest = useCallback(async (lat: number, lng: number, opts?: { auto?: boolean }) => {
    if (!convoyId || !userId || !userName) return false;

    const now = Date.now();
    if (now - lastRescueSentAtRef.current < RESCUE_COOLDOWN_MS) {
      const remaining = Math.ceil((RESCUE_COOLDOWN_MS - (now - lastRescueSentAtRef.current)) / 1000);
      toast.error(tr("Please wait {0}s before sending another rescue request", [remaining]));
      return false;
    }
    logActivity('rescue_sent');

    const request: RescueRequest = {
      id: crypto.randomUUID(),
      userId,
      userName,
      lat,
      lng,
      timestamp: Date.now(),
      medical: medicalForRescue(),
      discord: reachRef.current.discord,
    };

    mineRef.current = request;
    setHasPendingRescue(true);
    setResponders([]);
    setRescueTarget({ userId, userName, lat, lng });
    lastCallRef.current = { lat, lng };

    const reach = reachRef.current;
    const text = emergencyTextAction(settingsRef.current, userName, { lat, lng });
    const ways: RescueWay[] = [];
    if (reach.convoy) {
      ways.push({
        label: tr("your convoy"),
        send: async () => {
          // Out of the convoy since (the leader ended it): there's nobody on it to hear.
          if (!channelRef.current) return 'nobody';
          return (await channelRef.current.send({ type: 'broadcast', event: 'rescue_request', payload: request })) === 'ok' ? 'sent' : 'failed';
        },
      });
    }
    // The convoy, the crew and riders nearby (as chosen) by push, even if their app is closed.
    if (reach.convoy || reach.crew || reach.nearbyKm) ways.push(pushWay(reach, { lat, lng }, !!opts?.auto, reach.convoy ? convoyId : null));
    // This rider's own Discord, if they have one; the leader's phone posts to the leader's as the call reaches it.
    if (reach.discord) {
      ways.push({
        label: 'Discord',
        send: async () => {
          const r = await announceRescueToDiscord({ convoyId, riderName: userName, lat, lng });
          return r.ok ? 'sent' : r.skipped ? 'nobody' : 'failed';
        },
      });
    }
    if (!ways.length) {
      mineRef.current = null;
      setHasPendingRescue(false);
      toast.warning(tr("Rescue call not sent to anyone"), { description: tr("Settings → Safety chooses who it reaches."), action: text });
      return false;
    }
    const first = await startRescueCall(ways, (s) => {
      // The pause between calls is only for ones that went: a call that never left mustn't hold the next one up.
      if (s.sent.length) lastRescueSentAtRef.current = lastRescueSentAtRef.current || Date.now();
      if (s.sent.length || s.settled) sayRescueCall(s, text);
    });
    if (first.sent.length) lastRescueSentAtRef.current = now;
    else if (mineRef.current === request) sayRescueCall(first, text, () => closeMineRef.current());

    return true;
  }, [convoyId, userId, userName]);

  // Convenience wrapper used by the map overlay: grabs a fresh GPS fix itself.
  const sendRescueRequestFromGps = useCallback(async () => {
    const at = await rescuePosition();
    if (at) return void (await sendRescueRequest(at.lat, at.lng));
    toast.error(tr("Unable to get your location"), { action: emergencyTextAction(settingsRef.current, userName ?? '', null), duration: 15000 });
  }, [sendRescueRequest, userName]);

  const acknowledgeRescue = useCallback(async (requestId: string, riderUserId?: string, riderName?: string) => {
    if (!channelRef.current) return;

    await channelRef.current.send({
      type: 'broadcast',
      event: 'rescue_acknowledged',
      payload: { requestId, byLeader: true, riderUserId, riderName, responderName: userName ?? undefined },
    });

    setRescueRequests(prev => prev.filter(r => r.id !== requestId));
  }, [userName]);

  /**
   * "I'm on my way" from any convoy member: tells the rider in distress (and the
   * rest of the convoy) who's coming. The rescue route stays on everyone's map.
   */
  const respondToRescue = useCallback(async (request: RescueRequest) => {
    logActivity('rescue_answered', request.userName);
    if (!channelRef.current || !userId) return;
    const sent = await channelRef.current.send({
      type: 'broadcast',
      event: 'rescue_responding',
      payload: {
        requestId: request.id,
        riderUserId: request.userId,
        riderName: request.userName,
        responderId: userId,
        responderName: userName ?? 'A convoy member',
      },
    });
    // The card stays up until they've been told: they're waiting to hear someone's coming.
    if (sent !== 'ok') {
      toast.error(tr("{0} hasn't been told yet: no signal. Tap again.", [request.userName]));
      return;
    }
    setRescueRequests(prev => prev.filter(r => r.id !== request.id));
    toast.success(tr("{0} knows you're on the way", [request.userName]));
  }, [userId, userName]);

  // Leader dismissal closes the request for the whole convoy; a member
  // dismissing only hides the alert on their own screen.
  const dismissRescue = useCallback(async (requestId: string) => {
    const request = rescueRequests.find(r => r.id === requestId);
    setRescueRequests(prev => prev.filter(r => r.id !== requestId));
    if (!isLeader || !channelRef.current) return;

    clearRescueTarget(request?.userId);
    await channelRef.current.send({
      type: 'broadcast',
      event: 'rescue_dismissed',
      payload: { requestId, riderUserId: request?.userId },
    });
  }, [isLeader, rescueRequests]);

  const cancelRescueRequest = useCallback(async () => {
    if (!userId) return;
    closeMineRef.current();
    clearRescueTarget(userId);
    // Calling it off is worth the same trouble as calling: people may be on their way.
    const reach = reachRef.current;
    const at = lastCallRef.current ?? {};
    void startRescueCall([
      {
        label: 'convoy',
        send: async () => {
          if (!channelRef.current) return 'nobody';
          return (await channelRef.current.send({ type: 'broadcast', event: 'rescue_dismissed', payload: { requestId: userId, riderUserId: userId } })) === 'ok' ? 'sent' : 'failed';
        },
      },
      {
        label: 'push',
        send: async () =>
          (await notifyRescueCancel({ convoyId: reach.convoy ? convoyId : null, crewCode: reach.crew ? undefined : null, nearbyKm: reach.nearbyKm, ...at })) ? 'sent' : 'failed',
      },
    ], undefined, false);
  }, [userId, convoyId]);

  // Expose the rescue action to the Blacktop map overlay (which renders above
  // ActiveRide) so members can request/cancel rescue without leaving the map.
  useEffect(() => {
    registerRescueControls({
      hasPending: hasPendingRescue,
      canRequest: !!convoyId,
      send: sendRescueRequestFromGps,
      cancel: cancelRescueRequest,
    });
    return () => clearRescueControls();
  }, [convoyId, hasPendingRescue, sendRescueRequestFromGps, cancelRescueRequest]);

  return {
    rescueRequests,
    hasPendingRescue,
    responders,
    sendRescueRequest,
    acknowledgeRescue,
    respondToRescue,
    dismissRescue,
    cancelRescueRequest,
  };
}
