import { resetTips } from '@/features/guide';
import { isNativeApp, paymentsAvailable } from '@/lib/platform';
import { Suspense, lazy, useState, useRef, useEffect } from 'react';
import { noteMotionGranted } from '@/lib/motionPermission';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useProfile } from '@/features/profile';
import { EmergencyContactSettings, MedicalIdSettings, RESCUE_RADIUS_OPTIONS_KM, RescueDrillButton } from '@/features/rescue';
import { useNavigation } from '@/hooks/useNavigation';
import { useRideHistory } from '@/features/ride';
import {
  useSettings,
  AccentColorPicker,
  AUTO_RESCUE_MIN_G_THRESHOLD,
  AUTO_RESCUE_MAX_G_THRESHOLD,
  AUTO_RESCUE_MIN_STOP_WINDOW_SEC,
  AUTO_RESCUE_MAX_STOP_WINDOW_SEC,
  PilotVoiceSetting,
} from '@/features/settings';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { BreakdownCallButton, setBinderInBackup, useBinder } from '@/features/binder';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { BTLogo } from '@/components/BTLogo';
import { ArrowLeft, Flame, Navigation, Shield, ExternalLink, Eye, Gauge, Pencil, Heart, Palette, AlertTriangle, Video, CloudRain, Wind, Mountain, MessageSquare, ChevronDown, Globe2, Play, MonitorSmartphone, Radio, Sparkles, User, Users, Repeat, Bell, Volume2, Megaphone, Route, Spline, Lock,
  Maximize,
  HardDrive, ChevronRight,
  Ban,
  FolderLock,
} from 'lucide-react';
import { askNimiqFullscreen, canNimiqFullscreen, useNimiqFullscreen } from '@/lib/nimiqFullscreen';
import { clearAlarmPattern, hasAlarmPattern, requestPattern } from '@/features/alarm';
import { requestAutoRescueConsent } from '@/features/rescue';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { formatSpeed, getSpeedLabel, getDistanceLabel } from '@/lib/format';
import { NavigationApp } from '@/types/blacktop';
import { cn } from '@/lib/utils';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { DiscordSettingsCard, useDiscordIntegration } from '@/features/integrations/discord';
import { closureCountry } from '@/features/map/lib/closures';
import { discordWorksIn, pilotVoiceWorksIn, useHereCountry } from '@/lib/riderCountry';
import { openBlacktopMap } from '@/features/map';
import { useGarage } from '@/features/garage';
import { BurnFlameOverlay, markBurnReveal } from '@/components/BurnFlameOverlay';
import { LanguagePicker } from '@/components/LanguagePicker';
import { PageTips } from '@/features/guide';
import { useServerCap } from '@/lib/serverCaps';
import { FollowRow, useFollowOffered } from '@/features/follow';
import { getBlocked, clearBlocked } from '@/features/proximity';
import { clearParkedSpot } from '@/lib/parkedSpot';
import { CollapsibleSection } from '@/features/settings/components/CollapsibleSection';
import { BackupPanel } from '@/features/settings/components/BackupPanel';
import { MapLookCard } from '@/features/settings/components/MapLookCard';
import { windWarningsOn } from '@/features/map/lib/windRoute';
import { climbWarningsOn, warnsClimbs } from '@/features/map/lib/climbWarning';
import { useWhatsNew } from '@/lib/whatsNew';
import { RecoveryPanel } from '@/features/settings/components/RecoveryPanel';
import { NotificationSettings, usePush, disablePush } from '@/features/notifications';
import { clearSurveyAnswers, SurveyResultsTable } from '@/features/speedshop';
import { OwnerSalePanel, checkOwner, claimOwner, useAppOwner } from '@/features/salepack';
import { useDemoMode, setDemoMode } from '@/lib/demoMode';
import { StationManager, useRadioStations, burnRadioStations, resetRadio } from '@/features/radio';
// Loaded with the page, and not in the store build at all (crypto payments): see __STORE_BUILD__.
const NimiqTipCard = __STORE_BUILD__ ? null : lazy(() => import('@/features/tips').then((m) => ({ default: m.NimiqTipCard })));
import { CareList, useExperience, VEHICLES, VEHICLE_ORDER, RIDE_STYLES, type RideMode } from '@/features/experience';
import { PageHeader, HeaderButton } from '@/components/PageHeader';
import { tr } from '@/lib/i18n';
import { kmText, milesText } from '@/lib/units';
import { BetaPill } from '@/components/BetaPill';

/** iPhone / iPad (iPadOS reports itself as a Mac with touch). */
const IS_IOS =
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

export default function Settings() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const binder = useBinder();
  const whatsNew = useWhatsNew();
  const { profile, updateName, resetIdentity } = useProfile();
  const { preferredNavApp, updateNavApp } = useNavigation();
  const [blockedRiders, setBlockedRiders] = useState(() => getBlocked().length);
  const [alarmPattern, setAlarmPattern] = useState(() => hasAlarmPattern());
  const { burnAllData, stats } = useRideHistory();
  const { burnGarage } = useGarage();
  const exp = useExperience();
  const followOffered = useFollowOffered();
  const roadRatings = useServerCap('roadRatings');
  // The same on every render of a build, so the hook order never changes.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const nimiqFull = __STORE_BUILD__ ? false : useNimiqFullscreen();
  const { settings, toggleSpeedUnit, toggleDistanceUnit, updateSetting, updateSettings, toggleLeanAngle, setLeanAngleThreshold } = useSettings();
  // Discord's tile and switch, the pilot voice's download: not where they're blocked (a webhook already here stays in reach).
  const here = useHereCountry();
  const { integration: discord } = useDiscordIntegration();
  const showDiscord = discordWorksIn(here) || !!discord;
  const { stations: radioStations } = useRadioStations();
  const [showStations, setShowStations] = useState(false);
  const [burnStep, setBurnStep] = useState(0);
  const [burning, setBurning] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(profile.name);
  
  const nameInputRef = useRef<HTMLInputElement>(null);
  const { enabled: demoEnabled } = useDemoMode();
  const [demoActionRevealed, setDemoActionRevealed] = useState(false);
  const [demoHoldProgress, setDemoHoldProgress] = useState(0);
  // The BT logo: a tap opens the language picker, a 3 s hold reveals the demo toggle.
  const [languageOpen, setLanguageOpen] = useState(false);
  const demoHoldStartRef = useRef<number | null>(null);
  const demoHoldRafRef = useRef<number | null>(null);

  const cancelDemoHold = () => {
    demoHoldStartRef.current = null;
    if (demoHoldRafRef.current != null) {
      cancelAnimationFrame(demoHoldRafRef.current);
      demoHoldRafRef.current = null;
    }
    setDemoHoldProgress(0);
  };

  const startDemoHold = () => {
    demoHoldStartRef.current = performance.now();
    const tick = () => {
      if (demoHoldStartRef.current == null) return;
      const elapsed = performance.now() - demoHoldStartRef.current;
      const pct = Math.min(1, elapsed / 3000);
      setDemoHoldProgress(pct);
      if (pct >= 1) {
        void revealDemo();
        cancelDemoHold();
        return;
      }
      demoHoldRafRef.current = requestAnimationFrame(tick);
    };
    demoHoldRafRef.current = requestAnimationFrame(tick);
  };

  // Demo data is the owner's: the hold asks for the owner's password the first
  // time (the server checks it). Leaving demo mode never needs it.
  const isOwner = useAppOwner();
  const [ownerAsk, setOwnerAsk] = useState(false);
  const [ownerPw, setOwnerPw] = useState('');
  const [ownerBusy, setOwnerBusy] = useState(false);
  const revealDemo = async () => {
    if (demoEnabled || isOwner || (await checkOwner()) === true) {
      setDemoActionRevealed(true);
      return;
    }
    setOwnerPw('');
    setOwnerAsk(true);
  };
  const submitOwner = async () => {
    setOwnerBusy(true);
    const ok = await claimOwner(ownerPw);
    setOwnerBusy(false);
    if (!ok) {
      toast.error(tr("That isn't it."));
      return;
    }
    setOwnerAsk(false);
    setOwnerPw('');
    setDemoActionRevealed(true);
  };

  const handleToggleDemoMode = () => {
    const next = !demoEnabled;
    setDemoMode(next);
    toast.success(next ? tr("Demo data injected.") : tr("Personal stats restored."));
    setDemoActionRevealed(false);
  };

  useEffect(() => () => cancelDemoHold(), []);

  useEffect(() => {
    // Opened at Safety (What's new's Medical ID link): bring its Medical ID into view once the section has opened.
    if (searchParams.get('section') === 'safety') {
      window.setTimeout(() => document.querySelector('[data-tip="settings-medical"]')?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 450);
    }
    // Opened at Navigation (What's new's night map link): bring the night map into view.
    if (searchParams.get('section') === 'navigation') {
      window.setTimeout(() => document.querySelector('[data-tip="settings-night-map"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 450);
    }
    // Found in Blacktop Console's search: light the setting once its section has opened.
    const find = searchParams.get('find');
    if (find) {
      window.setTimeout(() => {
        const el = [...document.querySelectorAll<HTMLElement>('p, span, h2, h3, button, label')].find(
          (e) => e.textContent?.trim() === find && e.offsetParent !== null,
        );
        const row = (el?.closest('div') as HTMLElement | null) ?? el;
        if (!row) return;
        row.scrollIntoView({ block: 'center', behavior: 'smooth' });
        row.classList.add('search-flash');
        window.setTimeout(() => row.classList.remove('search-flash'), 2400);
      }, 500);
    }
    const tipStatus = searchParams.get('tip');
    if (tipStatus === 'success') {
      toast.success(tr("Thank you for your support!"));
    }
  }, [searchParams]);

  useEffect(() => {
    if (isEditingName && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [isEditingName]);

  const handleNameSave = () => {
    if (editedName.trim() && editedName.trim() !== profile.name) {
      updateName(editedName.trim());
    }
    setIsEditingName(false);
  };

  const handleNameKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleNameSave();
    } else if (e.key === 'Escape') {
      setEditedName(profile.name);
      setIsEditingName(false);
    }
  };

  const navApps: { id: NavigationApp; label: string }[] = [
    { id: 'google', label: tr("Google Maps") },
    { id: 'waze', label: tr("Waze") },
    { id: 'apple', label: tr("Apple Maps") },
    { id: 'blacktop', label: tr("Blacktop Maps") },
  ];


  const [burnOrigin, setBurnOrigin] = useState<{ x: number; y: number } | null>(null);
  // Belt-and-suspenders against a same-tick double-fire (e.g. a script
  // dispatching multiple click events before React re-renders the `disabled`
  // prop) - `burning` state alone can't catch that since it only takes
  // effect after the next render.
  const burnLockRef = useRef(false);
  // Demo or real is decided once, when the burn is confirmed. The demo burn
  // switches demo mode off partway through, so reading `demoEnabled` later
  // would turn it into a real burn (it did: the demo burn wiped real data).
  const [burnKind, setBurnKind] = useState<'demo' | 'real' | null>(null);
  const burnKindRef = useRef<'demo' | 'real' | null>(null);

  const handleBurn = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (burnStep === 0) {
      setBurnStep(1);
    } else if (burnStep === 1) {
      if (burnLockRef.current) return;
      burnLockRef.current = true;

      // Capture the button's center as the flame origin
      const rect = e.currentTarget.getBoundingClientRect();
      setBurnOrigin({
        x: rect.left + rect.width / 2,
        y: rect.top + rect.height / 2,
      });
      const kind = demoEnabled ? 'demo' : 'real';
      burnKindRef.current = kind;
      setBurnKind(kind);
      setBurning(true);

      if (kind === 'demo') {
        // Burning the demo account just takes the rider back to their own
        // account. Never touch real ride/garage data or the auth identity here.
        return;
      }
      try {
        // Together these two cover every input a Ride History receipt is
        // built from (ride stats/badges/G-data + bike name/photo) - receipts
        // aren't stored separately, so this also wipes the receipt bank.
        burnAllData();
        burnGarage();
        // Drop this device's push subscription (the server copy also goes with the account).
        void disablePush();
        clearSurveyAnswers();
        // Radio stations only reference local files, but the list itself goes too.
        resetRadio();
        void burnRadioStations();

      } catch (err) {
        console.error('Burn failed:', err);
      }
    }
  };

  const handleBurnPeak = async () => {
    // Screen is fully covered by flame/smoke — safe to swap routes underneath.
    const kind = burnKindRef.current;
    if (kind !== 'real') {
      // Demo burn (or a stray second peak): back to the rider's own account, nothing deleted.
      if (kind === 'demo') {
        setDemoMode(false);
        toast.success(tr("Back to your account"), { description: tr("Demo data cleared. Your own data is untouched.") });
      }
      setBurnStep(0);
      burnLockRef.current = false;
      return;
    }
    // One real burn per confirm, whatever the animation does.
    burnKindRef.current = null;
    try {
      await resetIdentity();
    } catch (e) {
      console.error('Identity reset failed:', e);
    }
    // A full reload, not a route change: in-memory stores (tracks, pins,
    // crew, convoy…) start empty too, not just what's on disk. The fresh app
    // finishes the flames (BurnReveal), so the reload happens under full cover.
    markBurnReveal();
    window.location.replace('/');
  };

  const handleBurnComplete = () => {
    setBurning(false);
    setBurnKind(null);
    burnKindRef.current = null;
  };

  const handleOpenNavApp = (appId: NavigationApp) => {
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const isAndroid = /Android/.test(navigator.userAgent);
    
    let appUrl = '';
    let fallbackUrl = '';
    
    if (appId === 'google') {
      appUrl = 'https://www.google.com/maps';
      fallbackUrl = isIOS 
        ? 'https://apps.apple.com/app/google-maps/id585027354'
        : isAndroid 
          ? 'https://play.google.com/store/apps/details?id=com.google.android.apps.maps'
          : 'https://www.google.com/maps';
    } else if (appId === 'apple') {
      appUrl = 'https://maps.apple.com/';
      fallbackUrl = isIOS 
        ? 'https://maps.apple.com/'
        : 'https://www.apple.com/maps/';
    } else if (appId === 'waze') {
      appUrl = 'https://waze.com/ul';
      fallbackUrl = isIOS 
        ? 'https://apps.apple.com/app/waze-navigation-live-traffic/id323229106'
        : isAndroid 
          ? 'https://play.google.com/store/apps/details?id=com.waze'
          : 'https://www.waze.com/download';
    }
    
    const newWindow = window.open(appUrl, '_blank');
    
    if ((isIOS || isAndroid) && newWindow) {
      setTimeout(() => {
        if (document.hidden === false && appUrl !== fallbackUrl) {
          window.open(fallbackUrl, '_blank');
        }
      }, 1500);
    }
  };

  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      {/* Header */}
      <PageHeader
        title={tr("Settings")}
        backTo="/"
        right={
          <button
            type="button"
            data-tip="settings-language"
            onPointerDown={(e) => { e.preventDefault(); startDemoHold(); }}
            onPointerUp={() => {
              const held = demoHoldStartRef.current != null ? performance.now() - demoHoldStartRef.current : Infinity;
              cancelDemoHold();
              if (held < 450) setLanguageOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setLanguageOpen(true);
              }
            }}
            onPointerLeave={cancelDemoHold}
            onPointerCancel={cancelDemoHold}
            onContextMenu={(e) => e.preventDefault()}
            className="relative rounded-lg touch-target select-none"
            aria-label={tr("Language (hold for demo data)")}
            style={{ WebkitTouchCallout: 'none' }}
          >
            <BTLogo size="md" />
            {demoHoldProgress > 0 && demoHoldProgress < 1 && (
              <span
                className="pointer-events-none absolute inset-0 rounded-lg border-2 border-accent"
                style={{ opacity: 0.3 + demoHoldProgress * 0.7 }}
              />
            )}
          </button>
        }
      />

      <Dialog open={ownerAsk} onOpenChange={(o) => !o && setOwnerAsk(false)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr("Owner's password")}</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submitOwner();
            }}
          >
            <Input type="password" autoComplete="current-password" value={ownerPw} onChange={(e) => setOwnerPw(e.target.value)} autoFocus />
            <Button type="submit" className="w-full" disabled={!ownerPw || ownerBusy}>
              {tr("Continue")}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      {/* Demo data toggle — only visible after a 3s long-press on the BT logo */}
      {demoActionRevealed && (
        <div className="mb-3 landscape:mb-2 flex-shrink-0 animate-slide-up">
          <button
            onClick={handleToggleDemoMode}
            className="w-full px-4 py-3 rounded-2xl bg-accent/10 border border-accent/40 text-accent text-sm font-semibold tracking-wide hover:bg-accent/20 transition-colors"
          >
            {demoEnabled ? tr("Revert to personal stats") : tr("Inject demo data")}
          </button>
        </div>
      )}


      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto min-h-0 pr-1 space-y-3 landscape:space-y-2">
        {/* Profile Section */}
        <section className="bg-card rounded-[20px] border border-white/[0.06] animate-slide-up h-[64px] landscape:h-14 flex items-center px-4 landscape:px-3">
          {isEditingName ? (
            <div className="flex-1 flex items-center h-full">
              <Input
                ref={nameInputRef}
                value={editedName}
                onChange={(e) => setEditedName(e.target.value)}
                onBlur={handleNameSave}
                onKeyDown={handleNameKeyDown}
                maxLength={20}
                className="text-sm font-medium h-9 rounded-lg bg-background/50 border-border/30 flex-1"
                placeholder={tr("Enter your name")}
              />
            </div>
          ) : (
            <button
              onClick={() => {
                setEditedName(profile.name);
                setIsEditingName(true);
              }}
              className="flex items-center justify-between w-full h-full text-left group"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="w-10 h-10 rounded-full bg-accent/15 text-accent flex items-center justify-center text-[15px] font-semibold shrink-0">
                  {profile.name.trim().charAt(0).toUpperCase() || '?'}
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-[15px] font-semibold truncate">{profile.name}</span>
                  <span className="text-[12px] text-muted-foreground">{tr("Tap to change your name")}</span>
                </div>
              </div>
              <Pencil className="w-4 h-4 text-muted-foreground shrink-0 ml-2" />
            </button>
         )}
        </section>

        {/* Settings grid */}
        {/* Single column: sections expand in place, so there are never half-empty rows. */}
        <div className="grid grid-cols-2 gap-3">
          {/* Demo */}
          <CollapsibleSection
            icon={Play}
            label={tr("Demo")} index={0}
            delayClass="delay-75"
            rightElement={<Play className="w-4 h-4 text-accent" />}
            onHeaderClick={() => navigate('/demo')}
          />

          {/* Setup answers — same choices as onboarding, applied instantly */}
          <CollapsibleSection icon={Sparkles} label={tr("Your Blacktop")} index={1} delayClass="delay-75" tip="settings-yours">
            <div className="space-y-5">
              <div>
                <p className="text-xs text-muted-foreground mb-2">{exp.terms.car ? tr("What you drive") : tr("What you ride")} <span className="opacity-60">{tr("(first is your main)")}</span></p>
                <div className="flex flex-wrap gap-1.5">
                  {VEHICLE_ORDER.map((v) => {
                    const info = VEHICLES[v];
                    const order = exp.vehicles.indexOf(v);
                    const on = order !== -1;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => exp.toggleVehicle(v)}
                        className={cn(
                          'pressable flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium',
                          on ? 'bg-accent text-accent-foreground border-accent' : 'border-border/50 text-muted-foreground hover:text-foreground'
                        )}
                      >
                        <info.icon className="w-4 h-4" />
                        {info.label}
                        {order === 0 && exp.vehicles.length > 1 && <span className="text-[9px] uppercase tracking-wider opacity-80">{tr("· main")}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-2">{exp.terms.car ? tr("Who you drive with") : tr("Who you ride with")}</p>
                <SegmentedChoice<RideMode>
                  value={exp.rideMode}
                  onChange={exp.setRideMode}
                  options={[
                    { id: 'solo', label: tr("Just me"), icon: User },
                    { id: 'group', label: tr("My crew"), icon: Users },
                    { id: 'both', label: tr("Both"), icon: Sparkles },
                  ]}
                />
              </div>
              <div>
                <p className="text-xs text-muted-foreground mb-2">{tr("Typical {0}", [exp.terms.ride])}</p>
                <div className="flex flex-wrap gap-1.5">
                  {RIDE_STYLES.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      role="radio"
                      aria-checked={exp.style === st.id}
                      onClick={() => exp.setStyle(st.id)}
                      className={cn(
                        'pressable flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium',
                        exp.style === st.id ? 'bg-accent text-accent-foreground border-accent' : 'border-border/50 text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <st.icon className="w-3.5 h-3.5" />
                      {st.title(exp.terms)}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">{tr("What you care about")}</p>
                <CareList />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{tr("App sounds")}</p>
                  <p className="text-[10px] text-muted-foreground">{tr("Clicks, toggles, sliders and confirmations. Alerts like hazards, cameras, crash checks, the alarm and directions always sound.")}</p>
                </div>
                <Switch checked={settings.uiSoundsEnabled !== false} onCheckedChange={(v) => updateSetting('uiSoundsEnabled', v)} />
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{tr("Ask when I set off")}</p>
                  <p className="text-[10px] text-muted-foreground">{tr("With Blacktop open on Home, it notices when you're moving and asks whether to start tracking or open the map. It uses your location only while the app is open, and only if you've already allowed it.")}</p>
                </div>
                <Switch checked={!!settings.setOffPromptEnabled} onCheckedChange={(v) => updateSetting('setOffPromptEnabled', v)} />
              </div>
              {settings.garageEnabled && (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{tr("Ask fuel prices when I stop")}</p>
                    <p className="text-[10px] text-muted-foreground">{tr("Pausing a ride at a fuel or charging station asks the price there, for everyone's map. Only the station, the fuel and the price are sent.")}</p>
                  </div>
                  <Switch checked={settings.fillUpPromptEnabled !== false} onCheckedChange={(v) => updateSetting('fillUpPromptEnabled', v)} />
                </div>
              )}
              {settings.garageEnabled && (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{tr("Living garage")}</p>
                    <p className="text-[10px] text-muted-foreground">{tr("Your vehicle picks up dust, spray, bugs and salt from its rides until you wash it in the Garage. Each ride's weather is looked up once, from roughly where it was.")}</p>
                  </div>
                  <Switch checked={settings.vehicleGrime !== false} onCheckedChange={(v) => updateSetting('vehicleGrime', v)} />
                </div>
              )}
              {settings.collectiblesEnabled && (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{tr("Pixel-art cards")}</p>
                    <p className="text-[10px] text-muted-foreground">{tr("Redraws the vehicle photos on your cards and the ones you've scanned in the SwitchBack art style. Your photos aren't changed.")}</p>
                  </div>
                  <Switch checked={!!settings.cardArtStyle} onCheckedChange={(v) => updateSetting('cardArtStyle', v)} />
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{tr("First-time tips")}</p>
                  <p className="text-[10px] text-muted-foreground">{tr("Each page points out a few things the first time you open it.")}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-11 shrink-0"
                  onClick={() => {
                    // Home first, then the tips come back: cleared here, Settings' own tips came straight up over the button.
                    navigate('/');
                    resetTips();
                    toast.success(tr("Tips will show again as you open each page."));
                  }}
                >
                  {tr("Show tips again")}
                </Button>
              </div>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium">{tr("Thermal / high-speed mode")}</p>
                  <p className="text-[10px] text-muted-foreground">{tr("For heat, long rides and low battery: no animation, no moving backdrop, a plain black-and-white look. Maps go lighter from the next start.")}</p>
                </div>
                <Switch checked={settings.thermalMode === true} onCheckedChange={(v) => updateSetting('thermalMode', v)} />
              </div>
              {/* Nimiq Pay mini app: full screen, asked for each time (Nimiq's rule). */}
              {!__STORE_BUILD__ && canNimiqFullscreen() && !nimiqFull && (
                <Button variant="outline" className="w-full rounded-2xl" onClick={askNimiqFullscreen}>
                  <Maximize className="w-4 h-4" />
                  {tr("Go full screen")}
                </Button>
              )}
              <Button variant="outline" className="w-full rounded-2xl" onClick={() => navigate('/setup')}>
                <Repeat className="w-4 h-4" />
                {tr("Redo full setup")}
              </Button>
            </div>
          </CollapsibleSection>

          {/* Safety */}
        <CollapsibleSection icon={AlertTriangle} label={tr("Safety")} index={2} delayClass="delay-100" tip="settings-safety" defaultOpen={searchParams.get('section') === 'safety'}>
          <div className="space-y-5">
            {/* Speed Alerts — they colour the live speed readout, so only for speed-focused riders */}
            {settings.speedFocusEnabled && (
            <div>
              <p className="text-xs text-muted-foreground mb-3">{tr("Speed alerts")}</p>
              {/* Tied to the road's limit (lib/speedLimit): the sliders below then only count where no limit is mapped. */}
              <div className="flex items-center justify-between gap-3 mb-4">
                <div>
                  <p className="text-sm font-medium">{tr("Use the speed limit")}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {tr("Amber over the road's limit, red at 10 % over, and the map pulls out once on red. The limits come from OpenStreetMap; where a road has none, the sliders below count.")}
                  </p>
                </div>
                <Switch checked={settings.speedLimitColours !== false} onCheckedChange={(v) => updateSetting('speedLimitColours', v)} />
              </div>
              {(() => {
                const u = settings.speedUnit;
                const label = getSpeedLabel(u);
                // Convert stored mph thresholds to displayed unit
                const toDisplay = (mph: number) => formatSpeed(mph, u);
                const fromDisplay = (display: number) =>
                  u === 'kph' ? Math.round(display / 1.60934) : display;
                const sliderMin = u === 'kph' ? 40 : 25;
                const sliderMax = u === 'kph' ? 400 : 250;
                const sliderStep = u === 'kph' ? 5 : 5;
                const amberDisplay = toDisplay(settings.amberSpeedThreshold);
                const redDisplay = toDisplay(settings.redSpeedThreshold);
                return (
                  <div className="space-y-5">
                    {/* Amber threshold */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <p className="text-sm font-medium text-warning">{tr("Amber warning")}</p>
                          <p className="text-[10px] text-muted-foreground">{tr("Display turns amber")}</p>
                        </div>
                        <span className="font-mono text-sm font-bold text-warning">
                          {amberDisplay} {label}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={sliderMin}
                        max={sliderMax}
                        step={sliderStep}
                        value={amberDisplay}
                        onChange={(e) => {
                          const newAmberMph = fromDisplay(Number(e.target.value));
                          updateSetting('amberSpeedThreshold', newAmberMph);
                          if (settings.redSpeedThreshold <= newAmberMph) {
                            updateSetting('redSpeedThreshold', Math.min(newAmberMph + 10, 250));
                          }
                        }}
                        className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer slider-amber"
                      />
                    </div>

                    {/* Red threshold */}
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <p className="text-sm font-medium text-destructive">{tr("Red alert")}</p>
                          <p className="text-[10px] text-muted-foreground">{tr("Display turns red")}</p>
                        </div>
                        <span className="font-mono text-sm font-bold text-destructive">
                          {redDisplay} {label}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={sliderMin}
                        max={sliderMax}
                        step={sliderStep}
                        value={redDisplay}
                        onChange={(e) => {
                          const newRedMph = fromDisplay(Number(e.target.value));
                          if (newRedMph > settings.amberSpeedThreshold) {
                            updateSetting('redSpeedThreshold', newRedMph);
                          }
                        }}
                        className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer slider-red"
                      />
                    </div>
                  </div>
                );
              })()}
            </div>

            )}

            {/* Auto Rescue */}
            <div className={cn(settings.speedFocusEnabled && 'border-t border-border/30 pt-4')}>
              <p className="text-xs text-muted-foreground mb-3">{tr("Auto rescue")}</p>
              <div className="flex items-center justify-between mb-2">
                <div className="pr-3">
                  <p className="text-sm font-medium flex items-center gap-1.5">{tr("Crash check")} <BetaPill className="text-accent" /></p>
                  <p className="text-[10px] text-muted-foreground">
                    {tr("After a hard knock while moving and then a stop, Blacktop checks in: \"Are you okay?\" No answer in 5 minutes and it alerts the people you choose below, with where you are. It's in beta: it can miss a crash or check in when you're fine. It isn't an emergency service.")}
                  </p>
                </div>
                <Switch
                  checked={settings.autoRescueEnabled}
                  onCheckedChange={async (v) => {
                    if (v) {
                      // iOS 13+: motion permission must be requested from a user gesture
                      const anyMotion = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
                      if (anyMotion && typeof anyMotion.requestPermission === 'function') {
                        try {
                          const res = await anyMotion.requestPermission();
                          if (res !== 'granted') {
                            toast.error(tr("Motion sensor permission denied"));
                            return;
                          }
                          noteMotionGranted();
                        } catch {
                          toast.error(tr("Could not enable motion sensor"));
                          return;
                        }
                      }
                    }
                    // Crash detection only goes on once the rider accepts the disclaimer.
                    if (v && !(await requestAutoRescueConsent())) return;
                    updateSetting('autoRescueEnabled', v);
                  }}
                />
              </div>

              {settings.autoRescueEnabled && (
                <div className="pt-3 border-t border-border/30 space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-sm font-medium">{tr("Impact sensitivity")}</p>
                      <span className="font-mono text-sm font-bold text-accent">
                        {settings.autoRescueGThreshold}{" "}{tr("G")}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={AUTO_RESCUE_MIN_G_THRESHOLD}
                      max={AUTO_RESCUE_MAX_G_THRESHOLD}
                      step={0.5}
                      value={settings.autoRescueGThreshold}
                      onChange={(e) => updateSetting('autoRescueGThreshold', Number(e.target.value))}
                      className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-[hsl(var(--accent))]"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                      <span>{AUTO_RESCUE_MIN_G_THRESHOLD}{" "}{tr("G (sensitive)")}</span>
                      <span>{AUTO_RESCUE_MAX_G_THRESHOLD}{" "}{tr("G (only crashes)")}</span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <p className="text-sm font-medium">{tr("Stop window after impact")}</p>
                      <span className="font-mono text-sm font-bold text-accent">
                        {settings.autoRescueStopWindowSec}{tr("s")}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={AUTO_RESCUE_MIN_STOP_WINDOW_SEC}
                      max={AUTO_RESCUE_MAX_STOP_WINDOW_SEC}
                      step={1}
                      value={settings.autoRescueStopWindowSec}
                      onChange={(e) => updateSetting('autoRescueStopWindowSec', Number(e.target.value))}
                      className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer accent-[hsl(var(--accent))]"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                      <span>{AUTO_RESCUE_MIN_STOP_WINDOW_SEC}{tr("s")}</span>
                      <span>{AUTO_RESCUE_MAX_STOP_WINDOW_SEC}{tr("s")}</span>
                    </div>
                  </div>

                  <p className="text-[10px] text-muted-foreground">
                    {tr("Acknowledge timeout:")}{" "}<span className="font-mono">5:00</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {tr("When auto-rescue sends, the phone sounds a siren so people nearby notice. Anyone can stop it.")}
                  </p>
                </div>
              )}
            </div>

            {/* Who the rescue triangle (and auto-rescue after a crash) reaches. */}
            <div className="pt-4 border-t border-border/30">
              <p className="text-xs text-muted-foreground mb-1">{tr("Who your rescue call reaches")}</p>
              <p className="text-[11px] text-muted-foreground/80 mb-3">{tr("The rescue button on the map and ride screen, and auto-rescue after a crash.")}</p>
              <div className="space-y-3">
                {(
                  [
                    ['rescueToConvoy', tr("Your convoy"), tr("Everyone you’re riding with: an alert card, your location and a route to you.")],
                    ['rescueToCrew', tr("Your crew"), tr("A push to your crew mates’ phones, even with the app closed.")],
                    ['rescueToDiscord', 'Discord', tr("A post in your connected Discord channel.")],
                    ['rescueToNearby', tr("Riders nearby"), tr("Other Blacktop riders close by who’ve opted in to help (Notifications → Riders near me who need help).")],
                  ] as const
                ).filter(([key]) => key !== 'rescueToDiscord' || showDiscord).map(([key, title, desc]) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <div className="pr-2">
                      <p className="text-sm font-medium">{title}</p>
                      <p className="text-[11px] text-muted-foreground">{desc}</p>
                    </div>
                    <Switch checked={settings[key]} onCheckedChange={(v) => updateSetting(key, v)} />
                  </div>
                ))}
                {settings.rescueToNearby && (
                  <div>
                    <p className="text-[11px] text-muted-foreground mb-1.5">{tr("How far to reach (about: riders’ areas are rounded to ~{0})", [kmText(11, settings.distanceUnit)])}</p>
                    <div className="grid grid-cols-4 gap-1.5">
                      {RESCUE_RADIUS_OPTIONS_KM.map((km) => (
                        <button
                          key={km}
                          onClick={() => updateSetting('rescueNearbyKm', km)}
                          className={cn(
                            'h-9 rounded-lg border text-xs font-mono font-semibold',
                            settings.rescueNearbyKm === km ? 'border-accent bg-accent/15 text-foreground' : 'border-border text-muted-foreground',
                          )}
                        >
                          {kmText(km, settings.distanceUnit)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* A text from the phone itself, for when the server can't be reached. */}
            <div className="pt-4 border-t border-border/30">
              <EmergencyContactSettings />
            </div>

            {/* The family's link, and whether mates' families see this rider. */}
            {followOffered && (
              <div className="pt-4 border-t border-border/30 space-y-3" data-tip="settings-follow">
                <FollowRow />
                {exp.showGroup && (
                  <div className="flex items-center justify-between gap-3">
                    <div className="pr-2">
                      <p className="text-sm font-medium">{tr("Show me on friends' family maps")}</p>
                      <p className="text-[11px] text-muted-foreground">{tr("When a convoy mate shares their ride with family, your name and place show on that map too, never your speed.")}</p>
                    </div>
                    <Switch checked={settings.familyCanSee === true} onCheckedChange={(v) => updateSetting('familyCanSee', v)} aria-label={tr("Show me on friends' family maps")} />
                  </div>
                )}
              </div>
            )}

            {/* What someone helping after a crash should know, on the crash screens. */}
            <div className="pt-4 border-t border-border/30" data-tip="settings-medical">
              <MedicalIdSettings />
            </div>

            {/* The rider's own documents (licence, breakdown cover, ID), in the Binder's "You" compartment. */}
            <div className="pt-4 border-t border-border/30">
              <button
                type="button"
                onClick={() => navigate('/binder')}
                className="w-full flex items-center gap-3 rounded-xl frost-accent bg-card/60 px-3 py-3 text-left touch-target"
              >
                <FolderLock className="w-5 h-5 text-accent shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium">{tr("Binder")}</span>
                  <span className="block text-[11px] text-muted-foreground">{tr("Your licence, breakdown cover and ID, locked with your alarm pattern.")}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
              <BreakdownCallButton className="mt-2" />
              <label className="mt-3 flex items-center justify-between gap-3">
                <span className="text-[12px] text-muted-foreground leading-snug">{tr("Include the Binder's details in backups. Its photos never leave this phone.")}</span>
                <Switch checked={!!binder.inBackup} onCheckedChange={(on) => setBinderInBackup(on)} />
              </label>
            </div>

            {/* Practice run: the crash check, then what a real call depends on and reaches. */}
            <div className="pt-4 border-t border-border/30">
              <RescueDrillButton />
            </div>

            {/* Anti-theft alarm */}
            <div className="pt-4 border-t border-border/30">
              <div className="flex items-center gap-2 mb-1">
                <Lock className="w-4 h-4 text-accent" />
                <p className="text-xs text-muted-foreground">{tr("Anti-theft alarm")}</p>
              </div>
              <p className="text-[11px] text-muted-foreground/80 mb-3">
                {tr("Lock the screen with a pattern while you're parked. If the vehicle is moved or knocked it warns you, then sounds a siren until the pattern is drawn. A running ride is paused.")}
              </p>
              <p className="text-sm font-medium mb-1.5">{tr("Sensitivity")}</p>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  ['low', tr("Low")],
                  ['normal', tr("Normal")],
                  ['high', tr("High")],
                ] as const).map(([level, label]) => (
                  <button
                    key={level}
                    onClick={() => updateSetting('alarmSensitivity', level)}
                    className={cn(
                      'h-9 rounded-lg border text-xs font-semibold',
                      settings.alarmSensitivity === level ? 'border-accent bg-accent/15 text-foreground' : 'border-border text-muted-foreground',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between gap-3 mt-3">
                <div className="pr-2">
                  <p className="text-sm font-medium">{tr("Unlock pattern")}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {alarmPattern ? tr("Set. Reset it to draw a new one the next time you arm.") : tr("You'll draw one the first time you arm the alarm.")}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!alarmPattern}
                  onClick={async () => {
                    // While peaks are hidden, only the pattern's owner can change it, straight to a new
                    // one (with none set the figures could never be shown again).
                    if (settings.logPeakTelemetry === false) {
                      if (!(await requestPattern('check', tr("Draw your unlock pattern"), tr("Only your current pattern can change it.")))) return;
                      if (await requestPattern('set', tr("Set your unlock pattern"), tr("You'll draw it to show your peak figures again."))) toast(tr("Unlock pattern changed"));
                      return;
                    }
                    clearAlarmPattern();
                    setAlarmPattern(false);
                    toast(tr("Unlock pattern reset"));
                  }}
                >
                  {tr("Reset")}
                </Button>
              </div>
              {/* Android app only: it alone can tell a Bluetooth intercom's press from wired earphones. */}
              {isNativeApp() && /Android/i.test(navigator.userAgent) && (
                <div className="flex items-center justify-between gap-3 mt-3">
                  <div className="pr-2">
                    <p className="text-sm font-medium">{tr("Turn off with my intercom")}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {tr("Press play / pause on your Bluetooth intercom or headset twice, quickly, to turn the alarm off without drawing the pattern. Only works with a Bluetooth device connected to this phone.")}
                    </p>
                  </div>
                  <Switch
                    checked={settings.alarmIntercomDisarm}
                    onCheckedChange={(v) => updateSetting('alarmIntercomDisarm', v)}
                  />
                </div>
              )}
              {IS_IOS && (
                <p className="text-[11px] text-muted-foreground/80 mt-3">
                  {tr("On iPhone, the lock can be swiped away. To stop that, turn on Guided Access (Settings → Accessibility → Guided Access), then triple-click the side button after arming.")}
                </p>
              )}
            </div>
          </div>
        </CollapsibleSection>

         {/* Ride Metrics Section */}
         <CollapsibleSection icon={Gauge} label={tr("Ride metrics")} index={3} delayClass="delay-200">
           <div className="space-y-3">
             <div className="flex items-center justify-between">
               <div>
                 <p className="text-sm font-medium">{tr("Speed")}</p>
                 <p className="text-[10px] text-muted-foreground">{tr("Currently")}{" "}{getSpeedLabel(settings.speedUnit)}</p>
               </div>
               <button
                 onClick={toggleSpeedUnit}
                 className="px-4 py-2 rounded-xl bg-secondary hover:bg-muted transition-colors font-mono font-semibold text-sm"
               >
                 {getSpeedLabel(settings.speedUnit)}
               </button>
             </div>
             <div className="flex items-center justify-between">
               <div>
                 <p className="text-sm font-medium">{tr("Distance")}</p>
                 <p className="text-[10px] text-muted-foreground">{tr("Currently")}{" "}{getDistanceLabel(settings.distanceUnit)}</p>
               </div>
               <button
                 onClick={toggleDistanceUnit}
                 className="px-4 py-2 rounded-xl bg-secondary hover:bg-muted transition-colors font-mono font-semibold text-sm"
               >
                 {getDistanceLabel(settings.distanceUnit).toUpperCase()}
               </button>
             </div>
           </div>

            <div className="mt-4 pt-3 border-t border-border/30">
              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <p className="text-sm font-medium">{tr("Spoken ride updates")}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {settings.speedFocusEnabled
                      ? tr("The radio voice reads out your ride time, distance and average.")
                      : tr("The radio voice reads out your ride time and distance.")}
                  </p>
                </div>
                <Switch
                  checked={settings.rideUpdatesEnabled}
                  onCheckedChange={(v) => updateSetting('rideUpdatesEnabled', v)}
                />
              </div>
              {settings.rideUpdatesEnabled && (
                <div className="grid grid-cols-4 gap-2 mt-3">
                  {[10, 20, 30, 60].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateSetting('rideUpdatesEvery', n)}
                      className={`rounded-lg py-2 text-xs font-semibold border transition-colors touch-target ${
                        (settings.rideUpdatesEvery || 30) === n ? 'bg-accent text-accent-foreground border-accent' : 'border-border/50 text-muted-foreground'
                      }`}
                    >
                      {n === 60 ? tr("Every hour") : tr("Every {0} min", [n])}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/30">
              <div>
                <p className="text-sm font-medium">{tr("Enable G-force gauge")}</p>
                <p className="text-[10px] text-muted-foreground">{tr("Live G-force gauge and max-G tracking during rides")}</p>
              </div>
              <Switch
                checked={settings.gForceEnabled}
                onCheckedChange={async (v) => {
                  if (v) {
                    // iOS 13+: motion permission must be requested from a user gesture
                    const anyMotion = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
                    if (anyMotion && typeof anyMotion.requestPermission === 'function') {
                      try {
                        const res = await anyMotion.requestPermission();
                        if (res !== 'granted') {
                          toast.error(tr("Motion sensor permission denied"));
                          return;
                        }
                        noteMotionGranted();
                      } catch {
                        toast.error(tr("Could not enable motion sensor"));
                        return;
                      }
                    }
                  }
                  updateSetting('gForceEnabled', v);
                }}
              />
            </div>

            {exp.canLean && (<>
            <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/30">
              <div>
                <p className="text-sm font-medium">{tr("Enable lean angle")}</p>
                <p className="text-[10px] text-muted-foreground">{tr("Track vehicle lean angle in real-time")}</p>
              </div>
              <Switch
                checked={settings.leanAngleEnabled}
                onCheckedChange={toggleLeanAngle}
              />
            </div>

            {settings.leanAngleEnabled && (
              <div className="pt-3 pb-4 border-t border-border/30 mt-3">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-sm font-medium text-destructive">{tr("Warning threshold")}</p>
                    <p className="text-[10px] text-muted-foreground">{tr("Arc glows red above this angle")}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-destructive">
                    {settings.leanAngleThreshold}°
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={90}
                  step={1}
                  value={settings.leanAngleThreshold}
                  onChange={(e) => setLeanAngleThreshold(Number(e.target.value))}
                  className="w-full h-2 bg-secondary rounded-full appearance-none cursor-pointer slider-red"
                />
                <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                  <span>20°</span>
                  <span>90°</span>
                </div>
              </div>
            )}
            </>)}

           <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/30">
             <div>
               <p className="text-sm font-medium">{tr("3D ride flyover")}</p>
               <p className="text-[10px] text-muted-foreground">{tr("3D route overview button in ride history")}</p>
             </div>
             <Switch
               checked={settings.flyoverEnabled}
               onCheckedChange={() => updateSetting('flyoverEnabled', !settings.flyoverEnabled)}
             />
           </div>
           <div className="flex items-center justify-between mt-4">
             <div>
               <p className="text-sm font-medium">{tr("Ride overlay")}</p>
               <p className="text-[10px] text-muted-foreground">{tr("Recorded overlay download in ride history")}</p>
             </div>
             <Switch
               checked={settings.rideOverlayEnabled}
               onCheckedChange={() => updateSetting('rideOverlayEnabled', !settings.rideOverlayEnabled)}
             />
           </div>
           {settings.rideOverlayEnabled && (
             <div className="mt-4 pt-3 border-t border-border/30 space-y-3">
               {([
                 {
                   key: 'overlayShape' as const,
                   title: tr("Overlay shape"),
                   desc: tr("Match your camera: landscape for most action cams, vertical for clips filmed upright."),
                   options: [{ id: 'landscape', label: tr("Landscape 16:9") }, { id: 'portrait', label: tr("Vertical 9:16") }],
                 },
                 {
                   key: 'overlayBackdrop' as const,
                   title: tr("Overlay background"),
                   desc: settings.overlayBackdrop === 'green'
                     ? tr("Green screen: lay it over your footage and key out the green (chroma key / green screen in your editor).")
                     : settings.overlayBackdrop === 'black'
                       ? tr("Black: lay it over your footage with the Screen or Lighten blend mode in your editor.")
                       : tr("Transparent WebM: put it on a track above your footage, nothing to key out. If your editor shows it on black, choose Green screen in Settings for your next ride."),
                   options: [{ id: 'transparent', label: tr("Transparent") }, { id: 'green', label: tr("Green screen") }, { id: 'black', label: tr("Black") }],
                 },
               ]).map((row) => (
                 <div key={row.key}>
                   <p className="text-sm font-medium">{row.title}</p>
                   <p className="text-[10px] text-muted-foreground mb-1.5">{row.desc}</p>
                   <div className={cn('grid gap-1.5', row.options.length === 3 ? 'grid-cols-3' : 'grid-cols-2')}>
                     {row.options.map((o) => (
                       <button
                         key={o.id}
                         onClick={() => updateSetting(row.key, o.id as never)}
                         className={cn(
                           'h-10 rounded-lg border text-xs font-semibold',
                           settings[row.key] === o.id ? 'border-accent bg-accent/15 text-foreground' : 'border-border text-muted-foreground',
                         )}
                       >
                         {o.label}
                       </button>
                     ))}
                   </div>
                 </div>
               ))}
             </div>
           )}
           {settings.rideOverlayEnabled && (
             <div className="flex items-center justify-between mt-4 pt-3 border-t border-border/30">
               <div>
                  <p className="text-sm font-medium">{tr("Voice channel recording")}</p>
                  <p className="text-[10px] text-muted-foreground">{tr("Add convoy voice audio to the recorded overlay. This also acts as your consent: riders with this off are never included in anyone else's recording — only riders who have it on can be heard.")}</p>
               </div>
               <Switch
                 checked={settings.voiceRecordingEnabled}
                 onCheckedChange={() => updateSetting('voiceRecordingEnabled', !settings.voiceRecordingEnabled)}
               />
             </div>
           )}
         </CollapsibleSection>


        {/* Navigation App Section */}
        <CollapsibleSection icon={Navigation} label={tr("Navigation")} index={4} delayClass="delay-200" defaultOpen={searchParams.get('section') === 'navigation'}>
          <div className="space-y-2">
            {navApps.map((app) => {
              const isSelected = preferredNavApp === app.id;
              return (
                <div
                  key={app.id}
                  className={cn(
                    "w-full flex items-center justify-between p-3 rounded-xl border transition-colors",
                    isSelected
                      ? "border-accent/40 bg-accent/10"
                      : "border-border/30 bg-card/30"
                  )}
                >
                  <button
                    onClick={() => updateNavApp(app.id)}
                    className={cn(
                      "flex-1 text-left text-sm touch-target font-medium",
                      isSelected ? "text-accent" : "text-foreground hover:text-accent"
                    )}
                  >
                    {app.label}
                  </button>
                  <button
                    onClick={() => (app.id === 'blacktop' ? openBlacktopMap() : handleOpenNavApp(app.id))}
                    className={cn(
                      "p-2 rounded-lg transition-colors",
                      isSelected
                        ? "text-accent hover:bg-accent/20"
                        : "text-muted-foreground hover:text-foreground hover:bg-muted"
                    )}
                    title={app.id === 'blacktop' ? tr("Preview Blacktop Maps") : tr("Open {0}", [app.label])}
                  >
                    {app.id === 'blacktop' ? <Eye className="w-4 h-4" /> : <ExternalLink className="w-4 h-4" />}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground mt-3">
            {tr("Blacktop opens your preferred app for directions")}
          </p>

          {preferredNavApp === 'blacktop' && (
            <div className="mt-3 pt-3 border-t border-border/30 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Volume2 className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Spoken directions")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Reads each turn aloud while you navigate on the Blacktop map, and lowers the radio and crew voice while it speaks. The turn banner stays on screen either way.")}
                  </p>
                </div>
                <Switch
                  checked={settings.navVoiceEnabled}
                  onCheckedChange={(v) => updateSetting('navVoiceEnabled', v)}
                />
              </div>

              {settings.navVoiceEnabled && (
                <div>
                  <p className="text-[10px] text-accent uppercase tracking-widest font-semibold mb-2">{tr("Voice style")}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {([
                      ['standard', tr("Standard")],
                      ['cockpit', tr("Cockpit")],
                      ['rally', tr("Rally")],
                    ] as const).map(([id, name]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => updateSetting('navVoiceStyle', id)}
                        className={`rounded-lg py-2 text-xs font-semibold border transition-colors ${
                          (settings.navVoiceStyle ?? 'standard') === id
                            ? 'bg-accent text-accent-foreground border-accent'
                            : 'border-border/50 text-muted-foreground'
                        }`}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {(settings.navVoiceStyle ?? 'standard') === 'rally'
                      ? tr("Pace notes only, called early: every corner and junction as left or right 1 (tightest) to 6 (nearly flat), joined when they come together. No road names.")
                      : (settings.navVoiceStyle ?? 'standard') === 'cockpit'
                        ? tr("Short, clipped prompts with a radio click before and after.")
                        : tr("Your phone's normal voice.")}
                  </p>
                </div>
              )}

              {pilotVoiceWorksIn(here) && <PilotVoiceSetting />}

              <div className="flex items-center justify-between gap-3" data-tip="settings-corners">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Spline className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Corner memory")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Remembers the corners you've ridden and how smooth you were, never how fast. The rally voice warns you where it was rough last time, your passenger sees it on their cards, and each ride's corner report says how you did against your usual. Worked out on this phone from your rides.")}
                  </p>
                </div>
                <Switch
                  checked={settings.cornerMemory}
                  onCheckedChange={(v) => updateSetting('cornerMemory', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Video className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Traffic cameras")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Show speed cameras & ANPR poles on the map when zoomed in. Crowd-sourced from OpenStreetMap — informational only, coverage varies by area.")}
                  </p>
                </div>
                <Switch
                  checked={settings.trafficCamerasEnabled}
                  onCheckedChange={(v) => updateSetting('trafficCamerasEnabled', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <CloudRain className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Weather overlay")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Animated rain radar on the Blacktop map, powered by RainViewer.")}
                  </p>
                </div>
                <Switch
                  checked={settings.weatherOverlayEnabled}
                  onCheckedChange={(v) => updateSetting('weatherOverlayEnabled', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <CloudRain className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Weather routing")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Warns when heavy rain sits on your route and offers a drier line.")}
                  </p>
                </div>
                <Switch
                  checked={settings.weatherRoutingEnabled}
                  onCheckedChange={(v) => updateSetting('weatherRoutingEnabled', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3" data-tip="settings-wind">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Wind className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Wind warnings")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Warns about strong side gusts on your route, before you set off and as you ride up to them.")}
                  </p>
                </div>
                <Switch
                  checked={windWarningsOn(settings.windWarnings)}
                  onCheckedChange={(v) => updateSetting('windWarnings', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3" data-tip="settings-climbs">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Mountain className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Climbs")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {warnsClimbs()
                      ? tr("Warns about climbs and steep descents as you ride up to them on a route, from the ground's heights along it.")
                      : tr("Warns about steep descents as you ride up to them on a route, from the ground's heights along it.")}
                  </p>
                </div>
                <Switch
                  checked={climbWarningsOn(settings.climbWarnings)}
                  onCheckedChange={(v) => updateSetting('climbWarnings', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Wind className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Wind on the map")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("Arrows across the Blacktop map showing which way the wind blows and how hard, from Open-Meteo.")}
                  </p>
                </div>
                <Switch
                  checked={settings.windOverlayEnabled}
                  onCheckedChange={(v) => updateSetting('windOverlayEnabled', v)}
                />
              </div>

              <div className="flex items-center justify-between gap-3" data-tip="road-closures">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Ban className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Road closures")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {closureCountry(here)
                      ? tr("Closed roads on the map, from the road authority and riders' reports, with a warning and a way round when one is on your route.")
                      : tr("Roads riders report closed, with a warning and a way round when one is on your route.")}
                  </p>
                </div>
                <Switch checked={settings.roadClosuresEnabled} onCheckedChange={(v) => updateSetting('roadClosuresEnabled', v)} aria-label={tr("Road closures")} />
              </div>

              {roadRatings && (
                <div className="space-y-3" data-tip="road-ratings">
                  <div className="flex items-center justify-between gap-3">
                    <div className="pr-2">
                      <div className="flex items-center gap-2 mb-1">
                        <Spline className="w-4 h-4 text-accent" />
                        <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Road ratings")}</p>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {tr("Roads on the Blacktop map coloured by how good they are to ride, from riders' corner reports. Zoom out for areas.")}
                      </p>
                    </div>
                    <Switch checked={settings.roadRatingsEnabled} onCheckedChange={(v) => updateSetting('roadRatingsEnabled', v)} aria-label={tr("Road ratings")} />
                  </div>
                  {exp.motorised && (
                    <div className="flex items-center justify-between gap-3">
                      <div className="pr-2">
                        <p className="text-sm font-medium">{tr("Help rate roads")}</p>
                        <p className="text-xs text-muted-foreground">
                          {settings.logPeakTelemetry === false
                            ? tr("Off while your peaks are private: corner scores stay on your phone with them.")
                            : tr("After a ride, each corner's score goes to the map with where the corner is, and nothing else: not you, your speed, your vehicle or when. Nothing near where a ride starts or ends is sent.")}
                        </p>
                      </div>
                      <Switch
                        checked={settings.rateRoads && settings.logPeakTelemetry !== false}
                        disabled={settings.logPeakTelemetry === false}
                        onCheckedChange={(v) => updateSetting('rateRoads', v)}
                        aria-label={tr("Help rate roads")}
                      />
                    </div>
                  )}
                </div>
              )}

              <div>
                <div className="flex items-center gap-2 mb-1">
                  <Route className="w-4 h-4 text-accent" />
                  <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Route preferences")}</p>
                </div>
                <p className="text-xs text-muted-foreground mb-2">
                  {tr("Keeps directions, twisty routes and loops off these wherever there's another way.")}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    ['navAvoidMotorways', tr("Avoid motorways")],
                    ['navAvoidTolls', tr("Avoid toll roads")],
                    ['navAvoidFerries', tr("Avoid ferries")],
                    ['navAvoidUnpaved', tr("Avoid unpaved roads")],
                  ] as const).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 rounded-lg border border-border/50 px-2.5 py-2 cursor-pointer">
                      <span className="text-xs">{label}</span>
                      <Switch checked={settings[key]} onCheckedChange={(v) => updateSetting(key, v)} />
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="pr-2">
                  <div className="flex items-center gap-2 mb-1">
                    <Users className="w-4 h-4 text-accent" />
                    <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Nearby riders")}</p>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tr("When another opted-in rider rides near you for a bit, Blacktop offers to join up. Both of you have to accept, then you share a convoy with voice. Convoy leaders can merge convoys and either leader can unmerge. Your name and position are only shared with opted-in riders within a few km, and only while you ride.")}
                  </p>
                  {blockedRiders > 0 && (
                    <button
                      onClick={() => {
                        clearBlocked();
                        setBlockedRiders(0);
                        toast.success(tr("Blocked riders cleared"));
                      }}
                      className="mt-1.5 text-[11px] text-accent hover:underline"
                    >
                      {blockedRiders === 1 ? tr("1 blocked rider") : tr("{0} blocked riders", [blockedRiders])}{" "}{tr("· Clear")}
                    </button>
                  )}
                </div>
                <Switch
                  checked={settings.proximityEnabled}
                  onCheckedChange={(v) => updateSetting('proximityEnabled', v)}
                />
              </div>
            </div>
          )}

          {/* Hazard warnings run on the ride screen too, so this sits outside the Blacktop-map-only block. */}
          <div className="mt-3 pt-3 border-t border-border/30">
            <div className="flex items-center justify-between gap-3">
              <div className="pr-2">
                <div className="flex items-center gap-2 mb-1">
                  <Megaphone className="w-4 h-4 text-accent" />
                  <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Spoken hazard warnings")}</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tr("Says it out loud when you're riding up to a reported hazard (\"Oil on the road ahead, 300 metres\") and lowers the radio and crew voice while it speaks. The warning banner shows either way.")}
                </p>
              </div>
              <Switch
                checked={settings.hazardVoiceEnabled}
                onCheckedChange={(v) => updateSetting('hazardVoiceEnabled', v)}
              />
            </div>
          </div>

          {exp.hasCar && (
          <div className="mt-3 pt-3 border-t border-border/30">
            <div className="flex items-center justify-between gap-3">
              <div className="pr-2">
                <div className="flex items-center gap-2 mb-1">
                  <MonitorSmartphone className="w-4 h-4 text-accent" />
                  <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Car display")}</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tr("Oversized, low-clutter Active Ride layout for wired Android screen mirroring (USB/HDMI head units). Kicks in automatically in landscape. Bluetooth-only units and iPhone can't mirror.")}
                </p>
              </div>
              <Switch
                checked={settings.carDisplayEnabled}
                onCheckedChange={(v) => updateSetting('carDisplayEnabled', v)}
              />
            </div>
          </div>
          )}

          <div className="mt-3 pt-3 border-t border-border/30">
            <div className="flex items-center justify-between gap-3">
              <div className="pr-2">
                <div className="flex items-center gap-2 mb-1">
                  <Radio className="w-4 h-4 text-accent" />
                  <p className="text-[10px] text-accent uppercase tracking-widest font-semibold">{tr("Blacktop Radio")}</p>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tr("Build stations from the music already on your device and switch between them on a radio dial during a ride. Files stay on your phone — nothing is uploaded.")}
                </p>
              </div>
              <Switch
                checked={settings.radioEnabled}
                onCheckedChange={(v) => {
                  updateSetting('radioEnabled', v);
                  if (v) setShowStations(true);
                }}
              />
            </div>
            {settings.radioEnabled && (
              <button
                type="button"
                onClick={() => setShowStations(true)}
                className="mt-3 w-full flex items-center justify-center gap-2 py-2 rounded-xl border border-accent/60 text-accent text-xs font-semibold"
              >
                <Radio className="w-3.5 h-3.5" />
                {radioStations.length ? tr("Manage stations ({0})", [radioStations.length]) : tr("Create your first station")}
              </button>
            )}
          </div>

          <MapLookCard />

          <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-border/30">
            <div className="pr-2">
              <p className="text-sm font-medium">{tr("Remember where I parked")}</p>
              <p className="text-[10px] text-muted-foreground">
                {tr("After each ride, asks whether to save where you parked: a pin on the map with walking directions back, plus the floor and bay in a multi-storey. Kept on this phone.")}
              </p>
            </div>
            <Switch
              checked={settings.parkedSpotEnabled}
              onCheckedChange={(v) => {
                updateSetting('parkedSpotEnabled', v);
                if (!v) clearParkedSpot();
              }}
            />
          </div>
        </CollapsibleSection>


        {/* Discord Integration */}
        {showDiscord && (
          <CollapsibleSection icon={MessageSquare} label={tr("Discord")} index={5} delayClass="delay-200">
            <DiscordSettingsCard />
          </CollapsibleSection>
        )}

        {/* Accent Color Section */}
        <CollapsibleSection icon={Palette} label={tr("Accent colour")} index={showDiscord ? 6 : 5} delayClass="delay-200">
          <AccentColorPicker 
            selected={settings.accentColor} 
            secondary={settings.secondaryAccentColor}
            onChange={(main, secondary) => updateSettings({ accentColor: main, secondaryAccentColor: secondary })}
          />
        </CollapsibleSection>

        {/* Privacy Section */}
        <CollapsibleSection icon={Shield} label={tr("Privacy")} index={showDiscord ? 7 : 6} wide={!showDiscord} delayClass="delay-250">
          <ul className="space-y-1.5 text-xs text-muted-foreground">
            <li>{tr("• Ride history stored locally on device")}</li>
            <li>{tr("• No background tracking unless ride is active")}</li>
            <li>{tr("• Voice is encrypted and never stored on a server; it's only in overlay videos of riders who opt in")}</li>
            {settings.blacktopWorldEnabled && <li>{tr("• Blacktop World shows you as an anonymous glow (to about {0}) while you ride, and crew boards see totals you publish", [kmText(110, settings.distanceUnit)])}</li>}
            <li>{tr("• Live convoy data is server-burned the moment a ride ends")}</li>
          </ul>
          <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-border/30">
            <div>
              <p className="text-sm font-medium">{tr("Log peak speed & Gs")}</p>
              <p className="text-[10px] text-muted-foreground">
                {settings.logPeakTelemetry !== false
                  ? tr("Top speed, peak G and max lean show across the app.")
                  : tr("Public Road Privacy: peak figures read -- everywhere and aren't shared. They're still recorded; your unlock pattern shows them again.")}
              </p>
            </div>
            <Switch
              checked={settings.logPeakTelemetry !== false}
              onCheckedChange={async (v) => {
                if (!v) {
                  // Hiding them needs a pattern to exist, or they could never be shown again.
                  if (!hasAlarmPattern() && !(await requestPattern('set', tr("Set your unlock pattern"), tr("You'll draw it to show your peak figures again.")))) return;
                  setAlarmPattern(true);
                  updateSetting('logPeakTelemetry', false);
                  return;
                }
                if (await requestPattern('check', tr("Draw your unlock pattern"), tr("Your pattern shows your peak speed, lean and G again."))) updateSetting('logPeakTelemetry', true);
              }}
            />
          </div>
          {exp.showGroup && settings.flyoverEnabled && (
            <div className="flex items-center justify-between gap-3 mt-4 pt-3 border-t border-border/30">
              <div>
                <p className="text-sm font-medium">{tr("Convoy replays")}</p>
                <p className="text-[10px] text-muted-foreground">
                  {tr("Riders in your convoys who have this on keep each other's lines for the 3D flyover, on their own phones: never your speed, and not the ends you rode alone. Turning it off stops new ones; lines already saved stay with their rides.")}
                </p>
              </div>
              <Switch checked={settings.convoyReplay === true} onCheckedChange={(v) => updateSetting('convoyReplay', v)} aria-label={tr("Convoy replays")} />
            </div>
          )}
          {/* What Blacktop keeps on this phone, by kind, with a way to clear each. */}
          <button
            type="button"
            data-tip="settings-storage"
            onClick={() => navigate('/storage')}
            className="mt-4 w-full flex items-center gap-3 rounded-xl frost-accent bg-card/60 px-3 py-3 text-left touch-target"
          >
            <HardDrive className="w-5 h-5 text-accent shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium">{tr("Storage")}</span>
              <span className="block text-[10px] text-muted-foreground">{tr("Videos, offline maps, radio and more: see what's using space and clear it.")}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
          <BackupPanel />
          <RecoveryPanel />
          {/* In the app there's no address bar to reach it by: what this phone lets Blacktop do, with a report to copy. */}
          {isNativeApp() && (
            <Button variant="outline" size="sm" onClick={() => navigate('/device-check')} className="w-full h-11 text-xs rounded-lg touch-target mt-3">
              {tr("Device check")}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-border/30">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/privacy')}
              className="h-9 text-xs rounded-lg touch-target"
            >
              {tr("Privacy Policy")}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/terms')}
              className="h-9 text-xs rounded-lg touch-target"
            >
              {tr("Terms & Safety")}
            </Button>
          </div>
          <p className="text-[10px] text-muted-foreground/70 mt-3">
            {tr("Battery use increases while a ride is active.")}
          </p>
        </CollapsibleSection>

        


        </div>

        {/* Notifications — full width, dropdown */}
        <NotificationsSection />

        {/* Blacktop World Opt-In — full width, dropdown */}
        <BlacktopWorldOptIn
          enabled={settings.blacktopWorldEnabled}
          onToggle={(v) => updateSetting('blacktopWorldEnabled', v)}
        />

        {/* Burn Button — always-open card in fixed burn colours, whatever the accent */}
        <section className="rounded-[18px] p-4 landscape:p-3 border border-[hsl(var(--burn))]/35 bg-[hsl(var(--burn))]/[0.06] backdrop-blur-xl animate-slide-up delay-300">
          <div className="flex items-center gap-2 mb-2">
            <Flame className="w-[18px] h-[18px] text-[hsl(var(--burn))]" strokeWidth={1.9} />
            <p className="text-[14px] font-semibold text-[hsl(var(--burn))]">{tr("Burn Button")}</p>
          </div>
          <p className="text-[13px] text-muted-foreground mb-3">
            {demoEnabled ? (
              <>{tr("You're in the demo account. Burning it takes you back to your own account; nothing of yours is deleted.")}</>
            ) : (
              <>
                {tr("Permanently deletes your name and all ride data ({0}) and returns you to the welcome screen.", [
                  `${stats.totalRides === 1 ? tr("1 ride") : tr("{0} rides", [stats.totalRides])}, ${milesText(stats.totalDistance)}`,
                ])}
              </>
            )}
          </p>
          <Button
            onClick={handleBurn}
            disabled={burning}
            variant={burnStep === 1 ? 'destructive' : 'ghost'}
            className={cn(
              'w-full h-11 font-semibold touch-target rounded-xl transition-all',
              burnStep === 0 &&
                'border border-[hsl(var(--burn))] text-[hsl(var(--burn))] hover:bg-[hsl(var(--burn))] hover:text-background',
              burnStep === 1 && 'animate-burn-pulse'
            )}
          >
            <Flame className="w-4 h-4 mr-2" />
            {demoEnabled ? (burnStep === 0 ? tr("BURN DEMO") : tr("CONFIRM: BACK TO MY ACCOUNT")) : burnStep === 0 ? tr("BURN ALL DATA") : tr("CONFIRM BURN")}
          </Button>
          {burnStep === 1 && (
            <Button onClick={() => setBurnStep(0)} variant="ghost" className="w-full mt-2 touch-target">
              {tr("Cancel")}
            </Button>
          )}
          {!demoEnabled && <p className="text-[11px] text-destructive text-center mt-3">{tr("This action cannot be undone")}</p>}
        </section>

        {/* What's new: every release, newest first. Glows (and Home's Settings button with it) until opened after an update. */}
        <button
          type="button"
          data-tip="settings-whats-new"
          onClick={() => navigate('/whats-new')}
          className={cn('w-full flex items-center gap-3 rounded-[18px] frost border border-border/60 px-4 py-3.5 text-left touch-target', whatsNew.unread && 'news-glow')}
        >
          <Sparkles className="w-5 h-5 text-accent shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold">{tr("What's new")}</span>
            <span className="block text-[11px] text-muted-foreground">{whatsNew.unread ? tr("There's an update to read") : tr("Every update, newest first")}</span>
          </span>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </button>

        {/* Tip Jar Section — Nimiq Pay, full card below Burn */}
        {NimiqTipCard && paymentsAvailable() && (
          <Suspense fallback={null}>
            <NimiqTipCard />
          </Suspense>
        )}

        {/* Demo account: every rider's Speedshop survey answers */}
        {demoEnabled && isOwner && <SurveyResultsTable />}
        {/* The owner's look over sale packs and what buyers reported */}
        {demoEnabled && isOwner && <OwnerSalePanel />}

        {/* Legal Disclaimer */}
        <p className="text-[10px] text-muted-foreground text-center px-4 pb-4">
          {tr("Blacktop is a ride logging tool, not a racing or enforcement-avoidance app.")}
        </p>
      </div>

      {showStations && <StationManager onClose={() => setShowStations(false)} />}

      <LanguagePicker open={languageOpen} onOpenChange={setLanguageOpen} />
      {/* Medical ID, once Safety is open and it's on screen. */}
      <PageTips
        page="settings-follow"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="settings-follow"]', text: tr("Make a link before you set off and your family can follow the ride on a live map, no app needed.") }]}
      />
      <PageTips
        page="settings-medical"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="settings-medical"]', text: tr("Your Medical ID shows on the crash screens for whoever helps you. Fill in only what you'd want a stranger to read.") }]}
      />
      {/* Road ratings, once Navigation is open and they're on screen. */}
      <PageTips
        page="settings-road-ratings"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="road-ratings"]', text: tr("See which roads ride best on the map, and help rate them if you like: only the corners' scores are sent.") }]}
      />
      {/* Wind warnings and the wind layer. */}
      <PageTips
        page="settings-wind"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="settings-wind"]', text: tr("Wind warnings check the gusts along your route at the time you'll get there. Wind on the map draws them as arrows.") }]}
      />
      {/* Climbs. */}
      <PageTips
        page="settings-climbs"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="settings-climbs"]', text: tr("Climbs reads the ground's heights along your route and warns you before a steep descent, and before a climb if you pedal.") }]}
      />
      {/* The map look's day / night preview. */}
      <PageTips
        page="settings-night-map"
        when={!languageOpen}
        scroll
        tips={[{ target: '[data-tip="night-map-preview"]', text: tr("Drag across the picture to compare your map look by day and at night.") }]}
      />
      {/* Newer rows, a set of their own so riders past the first tips still learn them. */}
      <PageTips
        page="settings-more"
        when={!languageOpen}
        scroll
        tips={[
          { target: '[data-tip="settings-storage"]', text: tr("Storage shows what's using space on this phone, and clears it.") },
          { target: '[data-tip="settings-whats-new"]', text: tr("What's new: every update, newest first. It glows when there's one you haven't read.") },
        ]}
      />
      {/* First-time tips */}
      <PageTips
        page="settings"
        when={!languageOpen}
        tips={[
          { target: '[data-tip="settings-yours"]', text: tr("Turn whole parts of the app on or off here. Home changes to match.") },
          { target: '[data-tip="settings-safety"]', text: tr("Set who a rescue call reaches, and run a drill to see it work without sending anything.") },
          { target: '[data-tip="settings-language"]', text: tr("Tap the logo to change language.") },
        ]}
      />

      <BurnFlameOverlay
        active={burning}
        origin={burnOrigin}
        onPeak={handleBurnPeak}
        onComplete={handleBurnComplete}
        // A real burn reloads the app under full cover (BurnReveal finishes the flames).
        holdAtPeak={burnKind === 'real'}
      />

    </div>
  );
}

function NotificationsSection() {
  const push = usePush();
  return (
    <CollapsibleSection icon={Bell} label={tr("Notifications")} delayClass="delay-300" status={push.enabled ? 'On' : ''}>
      <NotificationSettings />
    </CollapsibleSection>
  );
}

function BlacktopWorldOptIn({ enabled, onToggle }: { enabled: boolean; onToggle: (v: boolean) => void }) {
  return (
    <CollapsibleSection
      icon={Globe2}
      label={tr("Blacktop World")}
      delayClass="delay-300"
      status={enabled ? 'On' : ''}
    >
      <div className="space-y-3 text-[13px] text-muted-foreground leading-relaxed">
        <p>
          {(!__STORE_BUILD__ && paymentsAvailable())
            ? tr("The crew hub: a globe with crew convoys, leaderboards, weekly challenges, the arcade, Blacktank (a shared crew fuel fund) and trading-card drops on the map.")
            : tr("The crew hub: a globe with crew convoys, leaderboards, weekly challenges, the arcade and trading-card drops on the map.")}
        </p>
        <p>
          <span className="text-foreground font-medium">{tr("How to open it.")}</span>{" "}{tr("Once it's on, press and hold the spinning globe on the Home screen.")}
        </p>
        <p>
          <span className="text-foreground font-medium">{tr("What it shares.")}</span>{" "}{tr("While you ride, your position rounded to about 110 km is saved to our server, so you can be an anonymous glow on the globe. It's deleted when your ride ends. Crew boards see the totals you publish, and card drops you plant are visible to the riders you choose.")}
        </p>
        <Button
          onClick={() => onToggle(!enabled)}
          variant={enabled ? 'outline' : 'default'}
          className={cn('w-full h-11 font-semibold rounded-xl touch-target', !enabled && 'bg-accent hover:bg-accent/90 text-accent-foreground')}
        >
          <Globe2 className="w-4 h-4 mr-2" />
          {enabled ? tr("Turn off Blacktop World") : tr("Turn on Blacktop World")}
        </Button>
      </div>
    </CollapsibleSection>
  );
}

function SegmentedChoice<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { id: T; label: string; icon: React.ElementType }[];
}) {
  return (
    <div role="radiogroup" className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-secondary/50 border border-border/30">
      {options.map(({ id, label, icon: Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(id)}
            className={cn(
              'pressable flex flex-col items-center gap-1 py-2.5 rounded-xl text-xs font-medium',
              active ? 'bg-accent text-accent-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        );
      })}
    </div>
  );
}
