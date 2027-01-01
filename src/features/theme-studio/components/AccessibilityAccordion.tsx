import { AlertTriangle, Check, ChevronDown, ChevronUp, Info } from 'lucide-react';
import { cn } from '../../../utils/cn.ts';
import { formatContrastRatio, type ContrastSummary } from '../contrast.ts';
import { ThemeToggleSwitch } from './ThemeToggleSwitch.tsx';

export interface AccessibilityAccordionProps {
  open: boolean;
  onToggle: () => void;
  contrast: ContrastSummary;
  reduceTransparency: boolean;
  reduceMotion: boolean;
  onToggleReduceTransparency: (enabled: boolean) => void;
  onToggleReduceMotion: (enabled: boolean) => void;
}

/**
 * Collapsible live WCAG 2.1 contrast panel + synced accessibility toggles.
 */
export function AccessibilityAccordion({
  open,
  onToggle,
  contrast,
  reduceTransparency,
  reduceMotion,
  onToggleReduceTransparency,
  onToggleReduceMotion,
}: AccessibilityAccordionProps) {
  return (
    <section className="rounded-xl border border-border-subtle bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3.5 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        <span className="flex items-center gap-2">
          <Info size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <span className="text-sm font-semibold text-text-primary">Accessibility</span>
        </span>

        <span className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium',
              contrast.allPass
                ? 'border-ready-border bg-ready-soft text-ready'
                : 'border-warning-border bg-warning-soft text-warning',
            )}
          >
            {contrast.allPass ? (
              <Check size={12} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <AlertTriangle size={12} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span>
              {contrast.allPass
                ? 'Good contrast'
                : `${contrast.failingCount} low contrast`}
            </span>
          </span>

          {open ? (
            <ChevronUp size={15} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
          ) : (
            <ChevronDown size={15} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
          )}
        </span>
      </button>

      {open ? (
        <div className="flex flex-col gap-4 border-t border-border-subtle px-4 pt-3.5 pb-4">
          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-text-secondary">Contrast preview</span>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {contrast.pairs.map((pair) => (
                <li
                  key={pair.id}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    {pair.kind === 'focus' ? (
                      <span
                        className="inline-flex h-5 w-7 shrink-0 rounded-[4px] border-2"
                        style={{
                          backgroundColor: pair.background,
                          borderColor: pair.foreground,
                        }}
                        aria-hidden="true"
                      />
                    ) : (
                      <span
                        className="inline-flex h-5 w-7 shrink-0 items-center justify-center rounded-[4px] border border-border-subtle text-[10px] font-semibold"
                        style={{
                          backgroundColor: pair.background,
                          color: pair.foreground,
                        }}
                        aria-hidden="true"
                      >
                        Aa
                      </span>
                    )}
                    <span className="truncate text-text-primary">{pair.label}</span>
                  </span>

                  <span
                    className={cn(
                      'shrink-0 font-mono text-[11px] tabular-nums',
                      pair.passes ? 'text-text-secondary' : 'font-semibold text-warning',
                    )}
                  >
                    {formatContrastRatio(pair.ratio)} · {pair.passes ? 'Good' : 'Low'}
                  </span>
                </li>
              ))}
            </ul>
            <p className="pt-1 text-[11px] leading-relaxed text-text-muted">
              Aim for at least 4.5:1 for regular text and 3:1 for a focus ring. These samples only
              check the color pairs shown.
            </p>
          </div>

          <div className="flex flex-col gap-3.5 border-t border-border-subtle pt-3.5">
            <ThemeToggleSwitch
              id="studio-reduce-transparency"
              checked={reduceTransparency}
              onChange={onToggleReduceTransparency}
              label="Reduce transparency"
              description="Use solid surfaces instead of translucent glass."
            />
            <ThemeToggleSwitch
              id="studio-reduce-motion"
              checked={reduceMotion}
              onChange={onToggleReduceMotion}
              label="Reduce motion"
              description="Minimize transitions and movement in ORBIT."
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
