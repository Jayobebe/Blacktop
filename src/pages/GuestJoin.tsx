import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, X, UserRound, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { PixelLoader } from '@/components/PixelLoader';
import { SlidingPill } from '@/components/SlidingPill';
import { useConvoyState } from '@/features/convoy';
import { readConvoyQr, rideWith, setRideRole, type RideRole } from '@/features/pillion';
import { VEHICLES, VEHICLE_ORDER, type VehicleType } from '@/features/experience';
import { beginGuest } from '@/features/guest/lib/guestSetup';
import { clearGuest } from '@/features/guest/lib/guest';
import { displayNameSchema } from '@/lib/validation';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/**
 * Joining a convoy without Blacktop: a convoy QR opened with the phone's own camera lands here on
 * a phone with no profile. A name, what they're on, the ground rules, and they're in the lobby as
 * a guest (features/guest). Everything else is asked when it's needed: location as the ride
 * starts, the mic when they join voice. Nothing is kept after the ride.
 */
export default function GuestJoin() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { joinConvoy } = useConvoyState();
  const scanned = readConvoyQr([params.get('code') ?? '', params.get('r') ?? ''].filter(Boolean).join('.'));
  const [typedCode, setTypedCode] = useState('');
  const code = scanned?.code ?? typedCode;
  const [name, setName] = useState('');
  const [role, setRole] = useState<RideRole>('operator');
  const [vehicle, setVehicle] = useState<VehicleType>('motorcycle');
  const [agreed, setAgreed] = useState(false);
  const [joining, setJoining] = useState(false);

  const ready = code.length === 6 && name.trim().length > 0 && agreed && !joining;

  const join = async () => {
    const parsed = displayNameSchema.safeParse(name);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? tr("Invalid name"));
      return;
    }
    setJoining(true);
    try {
      if (!(await beginGuest(parsed.data, vehicle))) {
        toast.error(tr("Couldn't connect. Joining a ride needs a connection: check yours and try again."));
        return;
      }
      if (!(await joinConvoy(code))) {
        // The convoy wasn't there (ended, or a wrong code): nothing was kept.
        clearGuest();
        return;
      }
      setRideRole(role);
      rideWith(role === 'pillion' && scanned?.rider && scanned.code === code ? { userId: scanned.rider.userId, name: '', word: scanned.rider.word } : null);
      navigate('/lobby', { replace: true });
    } finally {
      setJoining(false);
    }
  };

  const onOff: [boolean, string][] = [
    [true, tr("Voice chat with the convoy")],
    [true, tr("Turn-by-turn and hazard warnings, spoken")],
    [true, tr("A rescue button that calls the convoy")],
    [true, tr("Your live speed and distance")],
    [false, tr("Nothing is kept: no history, stats or garage")],
  ];

  return (
    <div className="min-h-dvh safe-top safe-bottom px-4 pt-6 pb-8 flex flex-col items-center">
      <div className="w-full max-w-sm space-y-5">
        <div className="text-center space-y-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">{tr("Blacktop")}</p>
          <h1 className="text-2xl font-bold">{tr("Join the ride")}</h1>
          <p className="text-sm text-muted-foreground">
            {tr("No account needed. Pick a name your convoy will see, and you're in.")}
          </p>
        </div>

        {scanned ? (
          <p className="text-center font-mono text-2xl font-bold tracking-[0.3em]" aria-label={tr("Convoy code")}>{scanned.code}</p>
        ) : (
          <Input
            value={typedCode}
            onChange={(e) => setTypedCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder={tr("XXXXXX")}
            aria-label={tr("Convoy code")}
            className="h-14 text-center font-mono text-3xl tracking-widest uppercase"
            maxLength={6}
          />
        )}

        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={tr("Your name")}
          aria-label={tr("Your name")}
          maxLength={20}
          autoComplete="nickname"
          className="h-14 text-xl font-semibold"
        />

        {/* Riding something, or on the back of someone's */}
        <div className="relative grid grid-cols-2 gap-1 rounded-2xl border border-border/60 p-1" role="radiogroup" aria-label={tr("How you're coming")}>
          <SlidingPill className="rounded-xl" />
          {(['operator', 'pillion'] as RideRole[]).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={role === r}
              onClick={() => setRole(r)}
              className={cn('relative z-[1] min-h-12 rounded-xl text-sm font-semibold', role === r ? 'text-accent-foreground' : 'text-muted-foreground')}
            >
              {r === 'operator' ? tr("I'm riding") : tr("I'm a passenger")}
            </button>
          ))}
        </div>

        {role === 'operator' ? (
          <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={tr("What you're on")}>
            {VEHICLE_ORDER.map((v) => {
              const Icon = VEHICLES[v].icon;
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={vehicle === v}
                  aria-label={VEHICLES[v].label}
                  onClick={() => setVehicle(v)}
                  className={cn(
                    'min-h-14 rounded-xl border flex flex-col items-center justify-center gap-1 text-[10px] font-medium',
                    vehicle === v ? 'border-accent text-accent bg-accent/10' : 'border-border/60 text-muted-foreground',
                  )}
                >
                  <Icon className="w-5 h-5" />
                  <span className="leading-none truncate max-w-full px-0.5">{VEHICLES[v].label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <UserRound className="w-4 h-4 text-accent shrink-0" />
            {tr("Your rider's phone does the tracking. You get voice, waves, rescue and a map.")}
          </p>
        )}

        <div className="frost rounded-2xl p-4 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">{tr("For this ride")}</p>
          <ul className="space-y-1.5">
            {onOff.map(([on, text]) => (
              <li key={text} className="flex items-start gap-2 text-sm">
                {on ? <Check className="w-4 h-4 text-accent shrink-0 mt-0.5" /> : <X className="w-4 h-4 text-muted-foreground shrink-0 mt-0.5" />}
                <span className={on ? '' : 'text-muted-foreground'}>{text}</span>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-muted-foreground">
            {tr("Your phone asks for location, the microphone and motion when each is first needed.")}
          </p>
        </div>

        <label className="flex items-start gap-3 cursor-pointer rounded-2xl border border-border/60 p-3.5">
          <Checkbox checked={agreed} onCheckedChange={(v) => setAgreed(v === true)} className="mt-0.5" />
          <span className="text-xs leading-relaxed">
            {tr("I'm at least 16, I won't use the app while moving, and I agree to the")}{" "}
            <Link to="/privacy" className="text-accent underline">{tr("Privacy Policy")}</Link>{" "}{tr("and")}{" "}
            <Link to="/terms" className="text-accent underline">{tr("Terms & Safety")}</Link>.
          </span>
        </label>

        <Button onClick={join} disabled={!ready} className="w-full h-14 text-base font-semibold rounded-2xl">
          {joining ? <PixelLoader className="w-5 h-5 mr-2" /> : null}
          {joining ? tr("Joining...") : tr("Join the ride")}
          {!joining && <ChevronRight className="w-5 h-5 ml-1" />}
        </Button>

        <p className="text-center text-xs text-muted-foreground">
          {tr("Want to keep your rides?")}{" "}
          <Link to="/" className="text-accent underline">{tr("Set up Blacktop")}</Link>
        </p>
      </div>
    </div>
  );
}
