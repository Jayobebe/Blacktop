import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

/** A book's materials when it's open: the board round the pages and the ink of its header. */
export interface BookMaterial {
  /** The cover's own surface (a colour or a gradient). */
  board: string;
  /** Lettering on the board. */
  ink: string;
}

export const BOOK_MATERIALS = {
  logbook: { board: 'linear-gradient(160deg, #8a4b25 0%, #6d3819 50%, #4a230e 100%)', ink: '#f0cf83' },
  manuals: { board: 'linear-gradient(160deg, #3463c7 0%, #2a56b8 45%, #1e4192 100%)', ink: '#ffd43b' },
  binder: { board: 'linear-gradient(160deg, #23417f 0%, #1a3266 55%, #12254d 100%)', ink: 'rgba(255,255,255,0.9)' },
  clipboard: { board: 'linear-gradient(160deg, #a8743f 0%, #8c5a2b 50%, #6e431c 100%)', ink: '#fbf8f0' },
} satisfies Record<string, BookMaterial>;

/** Scrolls an open book back to its first line (a page turned). */
export function bookToTop() {
  document.querySelectorAll<HTMLElement>('[data-book-body]').forEach((el) => el.scrollTo({ top: 0 }));
}

/**
 * Every book in the Garage, one way: shut, its cover standing in the tab with
 * room above it (nothing it sticks up with ever reaches the tabs), lifting and
 * tilting under a pointer; open, it opens right there, every book the same
 * size: its own board round the pages, its name and Close along the top, the
 * pages scrolling inside it (or filling it, `fill`, for a book that turns pages).
 */
export function BookShell({
  open,
  cover,
  caption,
  title,
  subtitle,
  material,
  onClose,
  closeLabel,
  closeIcon,
  fill,
  revealKey,
  children,
}: {
  open: boolean;
  cover: ReactNode;
  caption?: ReactNode;
  title: string;
  subtitle?: string;
  material: BookMaterial;
  onClose: () => void;
  closeLabel?: string;
  closeIcon?: ReactNode;
  fill?: boolean;
  /** Changing it while open brings the book back into view (opened again at another page). */
  revealKey?: string;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    // Bring the opened book's top into view, the page under it staying where it is.
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      onClose();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [open, onClose]);
  useEffect(() => {
    if (!open) return;
    // Bring the opened book into view when part of it is off the screen.
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Its own height, not the rect's: the opening swing starts it small.
    if (r.top < 0 || r.top + el.offsetHeight > window.innerHeight) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [open, revealKey]);

  if (!open) {
    return (
      <div className="pt-6 pb-1 flex flex-col items-center">
        <div className="book-float">{cover}</div>
        {caption && <div className="mt-3 text-center text-[11px] text-muted-foreground">{caption}</div>}
      </div>
    );
  }
  return (
    <section
      ref={ref}
      aria-label={title}
      className="book-open relative mx-auto mt-2 w-full max-w-md h-[min(76dvh,680px)] min-h-[440px] scroll-mt-3 rounded-2xl border-[3px] border-black/85 shadow-[4px_6px_0_rgba(0,0,0,0.55)] flex flex-col overflow-hidden"
      style={{ background: material.board }}
    >
      {/* The board's grain and its welded edge. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.14] [background-image:radial-gradient(rgba(0,0,0,0.55)_1px,transparent_1px)] [background-size:5px_5px]" />
      <span aria-hidden className="pointer-events-none absolute inset-1 rounded-xl border border-white/10" />
      <header className="relative flex items-center gap-2 pl-4 pr-1.5 h-[52px] shrink-0">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-black uppercase tracking-[0.18em] leading-tight [text-shadow:0_2px_0_rgba(0,0,0,0.45)]" style={{ color: material.ink }}>
            {title}
          </p>
          {subtitle && <p className="truncate text-[10.5px] font-bold uppercase tracking-[0.14em] opacity-75" style={{ color: material.ink }}>{subtitle}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-11 px-3 rounded-xl inline-flex items-center gap-1.5 text-[12.5px] font-bold bg-black/25 hover:bg-black/40 transition-colors"
          style={{ color: material.ink }}
        >
          {closeIcon ?? <X className="w-4 h-4" />}
          {closeLabel ?? tr("Close")}
        </button>
      </header>
      <div
        data-book-body
        className={cn('relative flex-1 min-h-0 px-2 pb-2', fill ? 'flex flex-col' : 'overflow-y-auto overscroll-contain')}
      >
        {children}
      </div>
    </section>
  );
}
