import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

export interface ArtworkLightboxProps {
  open: boolean;
  src: string | null | undefined;
  title: string;
  subtitle?: string;
  onClose: () => void;
}

/**
 * Centered large cover preview lightbox (solid dark scrim, zero backdrop blur).
 * Mounted strictly on Lyrics & Editor left cover and Album detail header cover.
 * Uses `role="dialog" aria-modal="true"` so playback shortcuts pause automatically.
 */
export function ArtworkLightbox({
  open,
  src,
  title,
  subtitle,
  onClose,
}: ArtworkLightboxProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<Element | null>(null);

  useEffect(() => {
    if (!open || !src) return;
    triggerRef.current = document.activeElement;
    closeBtnRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      if (triggerRef.current instanceof HTMLElement) {
        triggerRef.current.focus();
      }
    };
  }, [open, src, onClose]);

  if (!open || !src) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Artwork preview for ${title}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          e.stopPropagation();
          onClose();
        }
      }}
      className="fixed inset-0 z-[var(--z-modal)] flex flex-col items-center justify-center gap-4 bg-bg/90 p-6"
    >
      <button
        ref={closeBtnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close artwork preview"
        title="Close (Esc)"
        className="absolute top-5 right-5 inline-flex h-9 w-9 items-center justify-center rounded-pill border border-border-strong bg-surface text-text-primary shadow-card transition-colors duration-[var(--duration-fast)] hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        <X size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <img
        src={src}
        alt={`${title} cover artwork`}
        className="max-h-[72vh] max-w-[min(90vw,640px)] rounded-xl border border-border-subtle bg-surface object-contain shadow-elevated"
      />

      <div className="max-w-[min(90vw,640px)] text-center">
        <div className="truncate text-sm font-semibold text-text-primary">{title}</div>
        {subtitle ? (
          <div className="mt-0.5 truncate text-xs text-text-secondary">{subtitle}</div>
        ) : null}
      </div>
    </div>
  );
}
