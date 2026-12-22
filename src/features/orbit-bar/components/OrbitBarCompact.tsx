import { forwardRef } from 'react';
import { ChevronDown, Orbit, Timer } from 'lucide-react';
import { cn } from '../../../utils/cn.ts';
import { formatPresetDuration, type OrbitBarFocusPreset } from '../orbitBarHelpers.ts';

export interface OrbitBarCompactProps {
  expanded: boolean;
  focusPreset: OrbitBarFocusPreset;
  focusPreviewRunning: boolean;
  onToggle: () => void;
  panelId?: string;
  className?: string;
}

/**
 * Compact Orbit Bar pill aligned with `design/reference/02-orbit-bar/orbit-bar-compact.jpg`.
 * Displays ORBIT brand mark, focus readiness status, preset duration, and expand chevron.
 */
export const OrbitBarCompact = forwardRef<HTMLButtonElement, OrbitBarCompactProps>(
  function OrbitBarCompact(
    { expanded, focusPreset, focusPreviewRunning, onToggle, panelId, className },
    ref,
  ) {
    const statusLabel = focusPreviewRunning ? 'Preview' : 'Ready';
    const durationLabel = formatPresetDuration(focusPreset);

    return (
      <button
        ref={ref}
        type="button"
        data-orbit-bar-trigger="true"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-haspopup="dialog"
        aria-controls={panelId}
        title="Toggle Orbit Bar (Ctrl+K)"
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-2.5 rounded-pill border px-3.5 text-xs shadow-card transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
          expanded
            ? 'border-accent-border bg-surface-elevated text-text-primary'
            : 'border-border-strong bg-surface text-text-primary hover:bg-surface-hover',
          className,
        )}
      >
        <Orbit
          size={16}
          strokeWidth={1.9}
          className="shrink-0 text-accent-secondary"
          aria-hidden="true"
        />

        <span className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={cn(
              'h-1.5 w-1.5 shrink-0 rounded-pill',
              focusPreviewRunning ? 'bg-ready' : 'bg-text-muted',
            )}
          />
          <span className="font-semibold text-text-primary whitespace-nowrap">{statusLabel}</span>
        </span>

        <span aria-hidden="true" className="h-3.5 w-px shrink-0 bg-border-subtle" />

        <span className="flex items-center gap-1.5 tabular-nums">
          <Timer size={13} strokeWidth={1.85} className="shrink-0 text-text-muted" aria-hidden="true" />
          <span className="font-semibold text-accent-secondary whitespace-nowrap">
            {durationLabel}
          </span>
        </span>

        <ChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className={cn(
            'shrink-0 text-text-secondary transition-transform duration-[var(--duration-fast)]',
            expanded && 'rotate-180',
          )}
        />
      </button>
    );
  },
);
