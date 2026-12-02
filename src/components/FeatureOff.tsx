import type { LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/PageHeader';
import { tr } from '@/lib/i18n';

interface FeatureOffProps {
  /** The page's own title, as its header reads when the feature is on. */
  title: string;
  icon: LucideIcon;
  /** One or two sentences: what the feature is and what turning it on does. */
  text: string;
  /** Turns the feature on (the page then shows itself). */
  onTurnOn: () => void;
  /** Where the page's back button goes. */
  backTo?: string;
}

/**
 * A page whose feature the rider has turned off: the page's own header, the
 * feature's picture, what it is, and Turn on right there (the art bible: never
 * a lone line of text on an empty screen, never a trip to Settings to find it).
 */
export function FeatureOff({ title, icon: Icon, text, onTurnOn, backTo = '/' }: FeatureOffProps) {
  const navigate = useNavigate();
  return (
    <div className="min-h-dvh flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      <PageHeader title={title} backTo={backTo} />
      <div className="flex-1 flex flex-col landscape:flex-row items-center justify-center gap-6 landscape:gap-10 text-center landscape:text-left max-w-md landscape:max-w-2xl mx-auto w-full py-6">
        <div className="relative shrink-0">
          <div className="absolute inset-0 rounded-[2rem] bg-accent/20 blur-2xl" aria-hidden />
          <div className="relative w-32 h-32 landscape:w-28 landscape:h-28 rounded-[2rem] frost-accent flex items-center justify-center">
            <Icon className="w-14 h-14 text-accent-2" strokeWidth={1.5} />
          </div>
        </div>
        <div className="flex flex-col gap-4 w-full">
          <p className="text-[15px] text-muted-foreground leading-relaxed text-balance">{text}</p>
          <div className="flex flex-col gap-2">
            <Button size="lg" onClick={onTurnOn} className="w-full h-12 text-base font-semibold">
              {tr("Turn on")}
            </Button>
            <Button size="lg" variant="ghost" onClick={() => navigate('/settings')} className="w-full h-12 text-muted-foreground">
              {tr("More in Settings")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
