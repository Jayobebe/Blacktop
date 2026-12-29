import { hideAppReferrer, paymentsAvailable } from '@/lib/platform';
import { NativeBackButton, NativeLinks } from '@/components/NativeBridge';
import { installMotionRegrant } from '@/lib/motionPermission';
import { installErrorLog } from '@/lib/errorLog';
import { lazy, Suspense, useState, useEffect, useRef } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate, useLocation, useNavigationType } from "react-router-dom";
import { PushBridge, PushNudge } from "@/features/notifications";
import { endWarp, installWarpNavigation, warpActive } from "@/lib/warp";
import { CrewStatsPublisher } from "@/features/crew/CrewStatsPublisher";
import { useGuest } from "@/features/guest/lib/guest";
import { MaintenanceNotifier } from "@/features/garage";
import { EnterpriseSync } from "@/features/enterprise/components/EnterpriseSync";
import { useProfile } from "@/features/profile";
import { useSettings } from "@/features/settings";
import { burnExpiredTrips, getActiveRideStatus, packOldRides } from "@/features/ride";
import { useMapOverlay, useMapPresenceTracker } from "@/features/map";
import { RadioOverlay, PlayerProvider, FloatingRadioLayer } from "@/features/radio";

import { OrientationProvider } from "@/hooks/useOrientationLock";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { AppBootSkeleton } from "@/components/skeletons";
import { AppBackdrop } from "@/components/AppBackdrop";
import { PullToRefresh } from "@/components/PullToRefresh";
import { setMotionHeld } from "@/lib/homeHold";
import { setBackdropCruise, surgeBackdrop } from "@/lib/backdropMotion";
import { MapLoading } from "@/components/MapLoading";
import { RouteMeta } from "@/components/RouteMeta";
import { installInbox } from "@/lib/inbox";
import { HazardAlerts } from "@/features/hazards";
import { WindAlertHost } from "@/features/map/components/WindBanner";
import { ClimbAlertHost } from "@/features/map/components/ClimbBanner";
import { AlarmOverlay, PatternGateDialog } from "@/features/alarm";
import { UiSounds } from "@/components/UiSounds";
import { AutoRescueConsentDialog, RescueDrillHost, RescueAskHost } from "@/features/rescue";
import { CalendarReminders } from "@/features/calendar/lib/reminders";
import { StorageWatch } from "@/components/StorageWatch";
import { ReceiptFlight } from "@/features/ride/components/ReceiptFlight";
import { RouteRequestHost } from "@/features/convoy/components/RouteRequestHost";
import { FollowHost } from "@/features/follow/components/FollowHost";
import { RoadCardHost } from "@/features/roadcards/components/RoadCardHost";
import { SpeedLimitFeed } from "@/components/SpeedLimitFeed";
import { NimiqFullscreenPrompt } from "@/components/NimiqFullscreenPrompt";
import { BurnReveal } from "@/components/BurnFlameOverlay";
import Home from "./pages/Home";
import CreateConvoy from "./pages/CreateConvoy";
import JoinConvoy from "./pages/JoinConvoy";
import Lobby from "./pages/Lobby";
import SoloLobby from "./pages/SoloLobby";
import ActiveRide from "./pages/ActiveRide";
import { installDemoGuard } from '@/lib/demoGuard';
import { resumePendingRecovery } from '@/lib/recovery';
import { countOpen } from '@/lib/usage';
import { installBuildCheck, installStaleBuildReload } from '@/lib/staleBuild';
import { probeServerCaps } from '@/lib/serverCaps';
import { loadLocaleExtra } from '@/lib/i18n';

// Demo mode never writes to the server (lib/demoGuard).
installDemoGuard();
hideAppReferrer();
// iOS forgets motion access when the app closes: the first tap re-grants it.
installMotionRegrant();
// Blacktop Console's notifications: pushes the worker kept while the app was closed, and any that come in now.
installInbox();
installErrorLog();
// Before the router mounts: it has to hear Back first.
installWarpNavigation();
// Features shipped ahead of their migration stay hidden until the server has them.
probeServerCaps();
// A new version went live under an open page: reload for it instead of failing to open a screen.
installStaleBuildReload();
// A home-screen app can keep an old build for weeks: reload into a newer one when it's safe.
installBuildCheck(() => {
  try {
    if (localStorage.getItem('blacktop_active_ride') || localStorage.getItem('blacktop_active_convoy_id')) return true;
  } catch {
    return true;
  }
  return /^\/(ride|pillion|track|lobby|solo|spectate|follow)/.test(location.pathname);
});
// A recovery code made just before the app closed may have signed this phone out: sign back in with it.
void resumePendingRecovery();
// An app left open for days still counts each day it's looked at.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) void countOpen();
});


// Server reads cost money per request, so nothing refetches just because the app came back to the
// front (react-query's default: every query on screen, every time), a read is reused for a minute, and a
// failed one is tried once more, not three times. Screens that need fresher data say so themselves;
// pull-to-refresh still refetches everything on screen.
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, staleTime: 60_000, retry: 1 } },
});

// Screens off the ride-critical path load on demand, then get prefetched once
// the app is idle so they still open instantly (and offline) later.
const pageLoaders: Array<() => Promise<unknown>> = [];
function lazyPage<T extends React.ComponentType>(load: () => Promise<{ default: T }>) {
  pageLoaders.push(load);
  return lazy(load);
}
function prefetchPages() {
  const run = () => {
    // One after another, not all forty at once: each has to be read and compiled, and in one go that
    // stopped a phone's first taps on Home. What needs no signal later goes first (App's own order).
    void (async () => {
      for (const load of [...pageLoaders].sort((a, b) => Number(b === loadMap || b === loadPillion) - Number(a === loadMap || a === loadPillion))) {
        await load().catch(() => {});
        await new Promise((r) => setTimeout(r, 30));
      }
    })();
    // The rider's country for Blacktop World's globe (a no-op unless it's new or they've travelled).
    void import("@/lib/profileCountry").then((m) => m.syncProfileCountry()).catch(() => {});
    // Which country they're in, for what only works in some (kept on the phone).
    void import("@/features/ride/hooks/useRideHistory").then((m) => m.sweepPhotosSoon()).catch(() => {});
    void import("@/lib/riderCountry").then((m) => m.syncRiderCountry()).catch(() => {});
    // A Discord webhook the server used to keep comes home to the phone (once).
    void import("@/features/integrations/discord").then((m) => m.bringDiscordHome()).catch(() => {});
    // The anonymous daily tally of devices that opened the app (once a day a device).
    void countOpen();
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 5000 });
  else setTimeout(run, 2000);
}
// A passenger's screen, and the first run's: most starts need neither.
const loadPillion = () => import("./pages/PillionRide");
const PillionRide = lazyPage(loadPillion);
const Onboarding = lazyPage(() => import("./pages/Onboarding"));
const Track = lazyPage(() => import("./pages/Track"));
const DemoTour = lazyPage(() => loadLocaleExtra().then(() => import("./pages/DemoTour")));
const History = lazyPage(() => import("./pages/History"));
const RideDetail = lazyPage(() => import("./pages/RideDetail"));
const Garage = lazyPage(() => import("./pages/Garage"));
const Stats = lazyPage(() => import("./pages/Stats"));
const Wrapped = lazyPage(() => import("./pages/Wrapped"));
const Settings = lazyPage(() => import("./pages/Settings"));
const RescueLocation = lazyPage(() => import("./pages/RescueLocation"));
const Speedshop = lazyPage(() => import("./pages/Speedshop"));
const Install = lazyPage(() => import("./pages/Install"));
const PlanRoute = lazyPage(() => import("./pages/PlanRoute"));
const YourRoads = lazyPage(() => import("./pages/YourRoads"));
const TrackLearn = lazyPage(() => import("./pages/TrackLearn"));
const TripDetail = lazyPage(() => import("./pages/TripDetail"));
const CalendarPage = lazyPage(() => import("./pages/Calendar"));
const StoragePage = lazyPage(() => import("./pages/Storage"));
const BinderPage = lazyPage(() => import("./pages/BinderPage"));
const WhatsNewPage = lazyPage(() => loadLocaleExtra().then(() => import("./pages/WhatsNew")));
const SalePage = lazyPage(() => import("./pages/SalePage"));
const Follow = lazyPage(() => import("./pages/Follow"));
const PrivacyPolicy = lazyPage(() => loadLocaleExtra().then(() => import("./pages/PrivacyPolicy")));
const Terms = lazyPage(() => loadLocaleExtra().then(() => import("./pages/Terms")));
const NotFound = lazyPage(() => import("./pages/NotFound"));
// Not in the store build (crypto payments): see __STORE_BUILD__.
const Pay = __STORE_BUILD__ ? null : lazyPage(() => import("./pages/Pay"));
function JoinLink() {
  const { search } = useLocation();
  return <Navigate to={`/join-convoy${search}`} replace />;
}
function SwitchBackLink() {
  const { search, hash } = useLocation();
  return <Navigate to={`/arcade/switchback${search}${hash}`} replace />;
}
const DeviceCheck = lazyPage(() => import("./pages/DeviceCheck"));
const GuestJoin = lazyPage(() => import("./pages/GuestJoin"));
const GuestHome = lazyPage(() => import("./pages/GuestHome"));
const Setup = lazyPage(() => import("./pages/Setup"));
const EnterpriseLink = lazyPage(() => import("./pages/EnterpriseLink"));
const EnterpriseWelcome = lazyPage(() => import("./pages/EnterpriseWelcome"));
const EnterpriseDemo = lazyPage(() => loadLocaleExtra().then(() => import("./pages/EnterpriseDemo")));
const World = lazyPage(() => import("./pages/World"));
const SwitchBack = lazyPage(() => import("./pages/SwitchBack"));
const CrewConvoys = lazyPage(() => import("./pages/CrewConvoys"));
const Spectate = lazyPage(() => import("./pages/Spectate"));
const CrewLeaderboard = lazyPage(() => import("./pages/CrewLeaderboard"));
const CrewJoin = lazyPage(() => import("./pages/CrewJoin"));
const CrewChallenges = lazyPage(() => import("./pages/CrewChallenges"));
const Arcade = lazyPage(() => import("./pages/Arcade"));
const ArcadeHitHeavy = lazyPage(() => import("./pages/ArcadeHitHeavy"));
const ArcadePetrolHead = lazyPage(() => import("./pages/ArcadePetrolHead"));
const ArcadeGhostLap = lazyPage(() => import("./pages/ArcadeGhostLap"));
const ArcadeGridlock = lazyPage(() => import("./pages/ArcadeGridlock"));

// Lazy-loaded: MapLibre is heavy, so it isn't part of the first load.
// Prefetched at idle like the pages, so the map still opens with no signal.
const loadMap = () => import("@/features/map/components/BlacktopMapOverlay").then((m) => ({ default: m.BlacktopMapOverlay }));
const BlacktopMapOverlay = lazyPage(loadMap);



/**
 * Replays an entrance animation whenever the path changes: slide in from the
 * right on push, from the left on back/forward, fade on replace. Enter-only
 * (no exit) so the outgoing page unmounts immediately and ride/voice hooks
 * never run twice.
 */
/**
 * Inside the routes' Suspense, so its effect runs only once the page itself has
 * loaded and drawn: that's what lets the warp go (after a beat for layout).
 */
function RouteReady() {
  const { pathname } = useLocation();
  useEffect(() => {
    // Not cancelled: the warp must be let go even if this is torn down straight away.
    window.setTimeout(endWarp, 70);
  }, [pathname]);
  return null;
}

function PageTransition({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navType = useNavigationType();
  // A page change under the pixel warp (lib/warp) arrives already in place: no slide of its own.
  const animation = warpActive() ? "" : navType === "POP" ? "page-in-back" : navType === "REPLACE" ? "page-in-fade" : "page-in-forward";
  return (
    <div key={location.pathname} className={`${animation} page-safe-x`}>
      {children}
    </div>
  );
}

/**
 * Global backdrop. Tapping anything interactive nudges the wordmark belts;
 * arriving on a new page surges them, then they coast back to cruising speed.
 * While the map loads, the backdrop is the loading screen (in front of the
 * page, belts running fast) and pauses once the map has drawn. On the ride and
 * pillion screens it runs without the fish-eye lens (the lens is a CPU filter
 * redrawn every frame, too costly with the screen on all ride), and the belts
 * cruise faster past the amber speed threshold and faster again past red.
 * Pull-to-refresh lives here too since it drives the same backdrop.
 */
const CRUISE_MAP_LOADING = 6;
const RIDE_SCREENS = new Set(["/ride", "/pillion"]);

function BackdropHost({ mapOpen }: { mapOpen: boolean }) {
  const { pathname } = useLocation();
  const { ready: mapReady } = useMapOverlay();
  const mapLoading = mapOpen && !mapReady;

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (target?.closest?.('a, button, [role="button"], [role="tab"], [role="menuitem"], .pressable')) surgeBackdrop(4);
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const firstPath = useRef(true);
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    surgeBackdrop(30);
  }, [pathname]);

  // Opening the map: a burst, then the loading cruise holds the speed until it has drawn.
  useEffect(() => {
    if (mapOpen) surgeBackdrop(30);
  }, [mapOpen]);

  const rideScreen = RIDE_SCREENS.has(pathname);
  // The lettering goes at its own pace on a ride too, whatever the vehicle's doing (the speed isn't read here at all).
  const cruise = mapLoading ? CRUISE_MAP_LOADING : 1;
  useEffect(() => setBackdropCruise(cruise), [cruise]);

  const paused = mapOpen && mapReady;
  // The page under the map isn't drawn and none of its animations run (.map-over in index.css).
  useEffect(() => {
    document.documentElement.classList.toggle("map-over", paused);
    setMotionHeld(paused); // Home's globe and its lettering, drawn by script
    return () => {
      document.documentElement.classList.remove("map-over");
      setMotionHeld(false);
    };
  }, [paused]);
  return (
    <>
      <AppBackdrop paused={paused} front={mapLoading} flat={rideScreen && !mapLoading} />
      <PullToRefresh disabled={mapOpen || pathname === "/ride"} />
    </>
  );
}

function AppRoutes() {
  const { hasProfile, isLoading } = useProfile();
  const guest = useGuest();
  useSettings(); // Initialize accent color on app load

  // Burn trips: drop unstarred rides past the chosen window (no-op when off).
  useEffect(() => {
    burnExpiredTrips();
    // Rides saved before tracks were packed, once the app has settled.
    const t = window.setTimeout(() => {
      packOldRides();
      // Pieces of an overlay video no ride will claim (the app closed mid-recording).
      if (!getActiveRideStatus().isActive) void import("@/lib/overlayStore").then((m) => m.dropOverlayPieces());
    }, 4000);
    return () => window.clearTimeout(t);
  }, []);
  useEffect(() => { if (!isLoading) prefetchPages(); }, [isLoading]);

  // Skeleton of Home while checking auth/profile status
  if (isLoading) {
    return <AppBootSkeleton />;
  }

  // A guest (features/guest): joined a convoy from its QR with no profile. The lobby, the ride, and an end screen.
  if (!hasProfile && guest) {
    return (
      <PageTransition>
      <Suspense fallback={null}>
      <Routes>
        <Route path="/join" element={<JoinLink />} />
        <Route path="/join-convoy" element={<GuestJoin />} />
        <Route path="/lobby" element={<Lobby />} />
        <Route path="/ride" element={<ActiveRide />} />
        <Route path="/pillion" element={<PillionRide />} />
        <Route path="/follow/:id" element={<Follow />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="*" element={<GuestHome />} />
      </Routes>
      <RouteReady />
      </Suspense>
      </PageTransition>
    );
  }

  if (!hasProfile) {
    return (
      <PageTransition>
      <Suspense fallback={null}>
      <Routes>
        <Route path="/demo" element={<DemoTour />} />
        <Route path="/pay" element={Pay && paymentsAvailable() ? <Pay /> : <Navigate to="/" replace />} />
        <Route path="/device-check" element={<DeviceCheck />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/enterprise" element={<EnterpriseWelcome />} />
        <Route path="/enterprise/demo/:tier" element={<EnterpriseDemo />} />
        <Route path="/sale/:id" element={<SalePage />} />
        <Route path="/follow/:id" element={<Follow />} />
        {/* A convoy's QR opened by a phone's own camera, with no profile here: join the ride as a guest. */}
        <Route path="/join" element={<JoinLink />} />
        <Route path="/join-convoy" element={<GuestJoin />} />
        <Route path="*" element={<Onboarding />} />
      </Routes>
      <RouteReady />
      </Suspense>
      </PageTransition>
    );
  }

  return (
    <>
    {/* Background helpers for signed-in riders (render nothing). */}
    <CrewStatsPublisher />
    <MaintenanceNotifier />
    <EnterpriseSync />
    <PageTransition>
    <Suspense fallback={null}>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/create-convoy" element={<CreateConvoy />} />
      <Route path="/join-convoy" element={<JoinConvoy />} />
      {/* Shared join links: /join?code=ABC123 opens Join Convoy with the code in. */}
      <Route path="/join" element={<JoinLink />} />
      <Route path="/lobby" element={<Lobby />} />
      <Route path="/solo-lobby" element={<SoloLobby />} />
      <Route path="/ride" element={<ActiveRide />} />
      <Route path="/pillion" element={<PillionRide />} />
      <Route path="/track" element={<Track />} />
      <Route path="/track/learn" element={<TrackLearn />} />
      <Route path="/rescue" element={<RescueLocation />} />
      <Route path="/speedshop" element={<Speedshop />} />
      <Route path="/demo" element={<DemoTour />} />
      <Route path="/pay" element={Pay && paymentsAvailable() ? <Pay /> : <Navigate to="/" replace />} />
      <Route path="/device-check" element={<DeviceCheck />} />
      <Route path="/history" element={<History />} />
      <Route path="/ride/:id" element={<RideDetail />} />
      
      <Route path="/world" element={<World />} />
      <Route path="/world/card-wars" element={<SwitchBackLink />} />
      <Route path="/crew/convoys" element={<CrewConvoys />} />
      <Route path="/spectate/:id" element={<Spectate />} />
      <Route path="/crew/leaderboard" element={<CrewLeaderboard />} />
      <Route path="/crew/join" element={<CrewJoin />} />
      <Route path="/crew/challenges" element={<CrewChallenges />} />
      <Route path="/arcade" element={<Arcade />} />
      <Route path="/arcade/switchback" element={<SwitchBack />} />
      {/* Its old addresses, for battle and swap links already sent. */}
      <Route path="/arcade/blackgrid" element={<SwitchBack />} />
      {/* The game's old address: battle and swap links already sent still open. */}
      <Route path="/arcade/card-wars" element={<SwitchBack />} />
      <Route path="/arcade/hit-heavy" element={<ArcadeHitHeavy />} />
      <Route path="/arcade/petrol-head" element={<ArcadePetrolHead />} />
      <Route path="/arcade/ghost-lap" element={<ArcadeGhostLap />} />
      <Route path="/arcade/gridlock" element={<ArcadeGridlock />} />
      <Route path="/arcade/gridlock/:code" element={<ArcadeGridlock />} />
      {/* The game's old address: invitations already sent still open. */}
      <Route path="/arcade/derez-legacy" element={<ArcadeGridlock />} />
      <Route path="/arcade/derez-legacy/:code" element={<ArcadeGridlock />} />
      <Route path="/stats" element={<Stats />} />
      <Route path="/wrapped/:period" element={<Wrapped />} />
      <Route path="/garage" element={<Garage />} />
      <Route path="/settings" element={<Settings />} />
      <Route path="/install" element={<Install />} />
      <Route path="/routes/new" element={<PlanRoute />} />
      <Route path="/roads" element={<YourRoads />} />
      <Route path="/trip/:id" element={<TripDetail />} />
      <Route path="/calendar" element={<CalendarPage />} />
      <Route path="/storage" element={<StoragePage />} />
      <Route path="/binder" element={<BinderPage />} />
      <Route path="/whats-new" element={<WhatsNewPage />} />
      <Route path="/sale/:id" element={<SalePage />} />
      <Route path="/follow/:id" element={<Follow />} />
      <Route path="/privacy" element={<PrivacyPolicy />} />
      <Route path="/terms" element={<Terms />} />
      <Route path="/setup" element={<Setup />} />
      <Route path="/enterprise" element={<EnterpriseLink />} />
      <Route path="/enterprise/demo/:tier" element={<EnterpriseDemo />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
    <RouteReady />
    </Suspense>
    </PageTransition>
    </>
  );
}

const App = () => {
  const { isOpen } = useMapOverlay();
  useMapPresenceTracker();

  // Keep the overlay mounted once it's been opened so BlacktopMap retains
  // its MapLibre instance, cached tiles, and calculated route. Visibility
  // is toggled via CSS inside BlacktopMapOverlay instead of unmounting.
  const [hasEverOpened, setHasEverOpened] = useState(false);
  useEffect(() => { if (isOpen) setHasEverOpened(true); }, [isOpen]);

  return (
    <QueryClientProvider client={queryClient}>
      <AppErrorBoundary>
        <OrientationProvider>
          <PlayerProvider>
            <TooltipProvider>
              <Toaster />
              <Sonner />
              <UiSounds />
              <AutoRescueConsentDialog />
              <RescueDrillHost />
              {/* "Are you okay?" for a rescue asked for by hand off the ride screen (the map's R, Console's rescue action). */}
              <RescueAskHost />
              <CalendarReminders />
              {!__STORE_BUILD__ && <NimiqFullscreenPrompt />}
              <PatternGateDialog />
              <BrowserRouter>
                <BackdropHost mapOpen={isOpen} />
                <NativeBackButton />
                <NativeLinks />
                <PushBridge />
                <PushNudge />
                <ReceiptFlight />
                <RouteRequestHost />
                {/* Follow my ride: the family's link, sent to while it's on, and its sheet. */}
                <FollowHost />
                {/* Great roads ridden: looks through the rides, and shows a road card being earned. */}
                <RoadCardHost />
                {/* Inside the router: its notice's button opens /storage. */}
                <StorageWatch />
                {/* Hazard warnings ahead + "still there?", on the ride screen or the map. */}
                <HazardAlerts />
                <WindAlertHost />
                <ClimbAlertHost />
                {/* The road's speed limit, for the live speed card and its colours. */}
                <SpeedLimitFeed />
                {/* Finishes the burn flames after the post-burn reload. */}
                <BurnReveal />
                {/* Each page's title, description and indexing (index.html has the landing page's). */}
                <RouteMeta />
                <AppRoutes />
                {hasEverOpened && (
                  <Suspense fallback={<MapLoading />}>
                    <BlacktopMapOverlay />
                  </Suspense>
                )}
                <RadioOverlay />
                <FloatingRadioLayer />
                {/* Anti-theft lock: over everything, the map included, while armed. */}
                <AlarmOverlay />

              </BrowserRouter>
            </TooltipProvider>
          </PlayerProvider>
        </OrientationProvider>
      </AppErrorBoundary>
    </QueryClientProvider>
  );
};

export default App;
