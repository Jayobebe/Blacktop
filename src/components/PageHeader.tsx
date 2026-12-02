import { forwardRef, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { openedFromConsole } from '@/features/console/lib/consoleNavigate';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';
import { haptics } from '@/lib/haptics';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Route to go back to; defaults to browser history. Pass `false` for no back button. */
  backTo?: string | false;
  onBack?: () => void;
  backLabel?: string;
  /** Trailing actions (icon buttons, badges). */
  right?: ReactNode;
  /** Sticky translucent bar for long scrolling documents. */
  sticky?: boolean;
  className?: string;
}

/**
 * The one header every screen uses (games too): a square back button, title with an
 * optional subtitle, and trailing actions. Keeps size, spacing and hit areas
 * identical app-wide.
 */
export function PageHeader({ title, subtitle, backTo, onBack, backLabel = 'Back', right, sticky, className }: PageHeaderProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const goBack = () => {
    haptics.tick();
    if (onBack) return onBack();
    // Opened from Blacktop Console: straight back to it (Home's history entry remembers the Console card).
    if (openedFromConsole(location.state) && window.history.length > 1) return navigate(-1);
    if (typeof backTo === 'string') return navigate(backTo);
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  return (
    <header
      className={cn(
        'flex items-center gap-3 flex-shrink-0',
        sticky ? 'sticky top-0 z-20 -mx-4 px-4 py-3 bg-card/40 backdrop-blur-xl border-b border-white/[0.06] safe-top' : 'mb-4 landscape:mb-3',
        className
      )}
    >
      {backTo !== false && (
        <HeaderButton onClick={goBack} aria-label={backLabel}>
          <ChevronLeft className="w-5 h-5 -ml-0.5" strokeWidth={2.25} />
        </HeaderButton>
      )}
      <div className="flex-1 min-w-0">
        <h1 className="text-[clamp(18px,5.6vw,22px)] landscape:text-xl font-semibold tracking-[-0.025em] leading-tight line-clamp-2 text-balance">{title}</h1>
        {subtitle && <p className="text-[13px] text-muted-foreground leading-snug mt-0.5 line-clamp-2">{subtitle}</p>}
      </div>
      {right && <div className="flex items-center gap-2 shrink-0">{right}</div>}
    </header>
  );
}

/** The 40px icon button used in headers (a rounded square, like every button). */
export const HeaderButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }>(function HeaderButton({ className, children, active, ...props }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        'pressable w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
        'frost-accent text-foreground',
        active ? '!bg-accent/20' : 'hover:!bg-accent/10',
        className
      )}
      {...props}
    >
      {children}
    </button>
  );
});
