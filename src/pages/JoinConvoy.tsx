import { DemoLockNote, useDemoLocked } from '@/components/DemoLock';
import { demoBlocked } from '@/lib/demoGuard';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useConvoyState } from '@/features/convoy';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { UserPlus, ScanLine, X, Bike, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import type { Html5Qrcode } from 'html5-qrcode';
import { loadQrScanner } from '@/lib/qrScanner';
import { PageHeader } from '@/components/PageHeader';
import { readConvoyQr, rideWith, setRideRole, type RideRole } from '@/features/pillion';
import { tr } from '@/lib/i18n';
import { PageTips } from '@/features/guide';

export default function JoinConvoy() {
  const locked = useDemoLocked();
  const navigate = useNavigate();
  const { joinConvoy } = useConvoyState();
  // Operator or passenger is picked on Home's Join Convoy tile (?role=pillion).
  const [params] = useSearchParams();
  // Shared join links (the Discord convoy announcement) carry the code: /join?code=ABC123.
  const [code, setCode] = useState(() => (params.get('code') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6));
  const [isJoining, setIsJoining] = useState(false);
  const role: RideRole = params.get('role') === 'pillion' ? 'pillion' : 'operator';
  const [showScanner, setShowScanner] = useState(false);
  const scannedRef = useRef<ReturnType<typeof readConvoyQr>>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerContainerId = 'qr-scanner';

  const handleCodeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    // Only allow alphanumeric, uppercase, max 6 chars
    const value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    setCode(value);
  };

  const handleJoin = async (codeToJoin?: string) => {
    const joinCode = codeToJoin || code;
    if (joinCode.length !== 6) {
      toast.error(tr("Please enter a valid 6-character code"));
      return;
    }

    setIsJoining(true);
    
    try {
      const success = await joinConvoy(joinCode);
      if (success) {
        setRideRole(role);
        // A passenger rides with whoever's phone they scanned; a typed code says nobody yet (asked on their screen).
        const scanned = scannedRef.current;
        rideWith(role === 'pillion' && scanned?.rider && scanned.code === joinCode ? { userId: scanned.rider.userId, name: '', word: scanned.rider.word } : null);
        toast.success(tr("Joined convoy successfully"));
        navigate('/lobby');
      }
    } finally {
      setIsJoining(false);
    }
  };

  const startScanner = async () => {
    if (demoBlocked()) return;
    setShowScanner(true);
    
    // Wait for DOM to render
    await new Promise(resolve => setTimeout(resolve, 100));
    
    try {
      const html5QrCode = new (await loadQrScanner())(scannerContainerId);
      scannerRef.current = html5QrCode;
      
      await html5QrCode.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 250, height: 250 },
        },
        (decodedText) => {
          // Extract convoy code (expecting 6 alphanumeric chars)
          const read = readConvoyQr(decodedText);
          const scannedCode = read?.code ?? '';
          if (read) {
            stopScanner();
            scannedRef.current = read;
            setCode(scannedCode);
            toast.success(tr("Code scanned!"));
            // Auto-join after successful scan
            handleJoin(scannedCode);
          }
        },
        () => {
          // QR code not detected - ignore
        }
      );
    } catch (err) {
      console.error('[JoinConvoy] Scanner error:', err);
      toast.error(tr("Could not access camera"), { description: tr("Please check camera permissions") });
      setShowScanner(false);
    }
  };

  const stopScanner = async () => {
    if (scannerRef.current) {
      try {
        await scannerRef.current.stop();
        scannerRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setShowScanner(false);
  };

  // A convoy QR opened by the phone's own camera (or a shared link) joins straight away, under
  // this rider's own profile; `r` says whose phone it was on, for a passenger.
  const linkJoined = useRef(false);
  useEffect(() => {
    if (linkJoined.current || locked) return;
    const read = readConvoyQr([params.get('code') ?? '', params.get('r') ?? ''].filter(Boolean).join('.'));
    if (!read) return;
    linkJoined.current = true;
    scannedRef.current = read;
    void handleJoin(read.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (scannerRef.current) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      {/* Header */}
      <PageHeader title={tr("Join convoy")} backTo="/" />

      {/* First-time tips */}
      <PageTips
        page="join-convoy"
        when={!showScanner && !isJoining}
        tips={[
          { target: '[data-tip="join-scan"]', text: tr("Type the leader's code, or scan their QR here.") },
          {
            target: '[data-tip="join-role"]',
            text:
              role === 'pillion'
                ? tr("You're joining as a passenger: voice, waves and rescue. Scan your rider's own QR and the ride goes in your History too, on their phone's tracking.")
                : tr("You're joining as the operator. Going as a passenger instead? Go back and switch the Join Convoy tile to Passenger."),
          },
        ]}
      />

      {/* QR Scanner Overlay */}
      {showScanner && (
        <div className="fixed inset-0 z-50 safe-frame bg-background flex flex-col">
          <div className="p-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{tr("Scan convoy QR code")}</h2>
            <button
              onClick={stopScanner}
              aria-label={tr("Close")}
              className="glove-hit p-2 rounded-lg bg-secondary hover:bg-muted transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="flex-1 flex items-center justify-center p-4">
            <div
              id={scannerContainerId}
              className="w-full max-w-sm aspect-square rounded-2xl overflow-hidden"
            />
          </div>
          <p className="text-center text-muted-foreground text-sm pb-8">
            {tr("Point your camera at a convoy QR code")}
          </p>
        </div>
      )}

      <div className="flex-1 flex flex-col landscape:flex-row items-center justify-center gap-4 landscape:gap-8 animate-fade-in min-h-0">
        {/* Icon and description - left side in landscape */}
        <div className="flex flex-col items-center landscape:items-start landscape:flex-1 landscape:max-w-xs">
          <div className="w-20 h-20 landscape:w-16 landscape:h-16 rounded-full bg-secondary flex items-center justify-center mb-4 landscape:mb-2">
            <UserPlus className="w-10 h-10 landscape:w-8 landscape:h-8 text-muted-foreground" />
          </div>
          <h2 className="text-lg landscape:text-base font-display font-semibold mb-1">{tr("Enter convoy code")}</h2>
          <p className="text-muted-foreground text-center landscape:text-left text-sm landscape:text-xs max-w-xs">
            {tr("Ask your convoy leader for the 6-character code or scan the QR")}
          </p>
        </div>

        {/* Input and buttons - right side in landscape */}
        <div className="w-full max-w-xs space-y-3 landscape:flex-1 landscape:max-w-xs">
          {/* Riding the bike, or on the back of it (chosen on Home's Join Convoy tile) */}
          <p data-tip="join-role" className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground text-center">
            {role === 'pillion' ? <UserRound className="w-3.5 h-3.5 text-accent shrink-0" /> : <Bike className="w-3.5 h-3.5 text-accent shrink-0" />}
            {role === 'pillion'
              ? tr("Passenger: voice, waves, rescue and a map. Your rider's phone does the tracking.")
              : tr("Riding: map, stats and the full ride screen.")}
          </p>

          <Input
            type="text"
            value={code}
            onChange={handleCodeChange}
            placeholder={tr("XXXXXX")}
            className="h-14 landscape:h-12 text-center font-mono text-3xl landscape:text-2xl tracking-widest uppercase bg-card border-2 focus:border-accent"
            maxLength={6}
            autoFocus={!locked}
            disabled={locked}
          />
          
          <div className="flex gap-2">
            <Button
              onClick={() => handleJoin()}
              disabled={code.length !== 6 || isJoining || locked}
              className="flex-1 h-12 landscape:h-10 text-base landscape:text-sm font-semibold touch-target"
            >
              {isJoining ? tr("Joining...") : tr("Join convoy")}
            </Button>
            
            <Button
              data-tip="join-scan"
              onClick={startScanner}
              aria-label={tr("Scan convoy QR code")}
              variant="outline"
              disabled={locked}
              className="h-12 landscape:h-10 px-4 touch-target"
            >
              <ScanLine className="w-5 h-5" />
            </Button>
          </div>
          {locked && <DemoLockNote />}
        </div>
      </div>
    </div>
  );
}
