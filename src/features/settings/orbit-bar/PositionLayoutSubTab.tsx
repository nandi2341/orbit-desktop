import { Columns3, Move, RotateCcw } from 'lucide-react';
import { ORBIT_BAR_LIMITS } from '../../orbit-bar/orbitBarConfig.ts';
import { ThemeToggleSwitch } from '../../theme-studio/components/ThemeToggleSwitch.tsx';
import type {
  OrbitBarPositionAnchor,
  OrbitBarPositionConfig,
} from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';
import { OrbitBarCardHeader, OrbitBarSlider } from './OrbitBarControls.tsx';

export interface PositionLayoutSubTabProps {
  position: OrbitBarPositionConfig;
  alwaysOnTopSupported: boolean;
  onChange: (patch: Partial<OrbitBarPositionConfig>) => void;
  onResetPosition: () => void;
}

const ANCHOR_OPTIONS: readonly {
  id: OrbitBarPositionAnchor;
  label: string;
  alignClass: string;
}[] = [
  { id: 'top-left', label: 'Top Left', alignClass: 'justify-start' },
  { id: 'top-center', label: 'Top Center', alignClass: 'justify-center' },
  { id: 'top-right', label: 'Top Right', alignClass: 'justify-end' },
];

export function PositionLayoutSubTab({
  position,
  alwaysOnTopSupported,
  onChange,
  onResetPosition,
}: PositionLayoutSubTabProps) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Move size={16} strokeWidth={1.85} />}
          title="Position"
          action={
            <button
              type="button"
              onClick={onResetPosition}
              className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
              <span>Reset position</span>
            </button>
          }
        />

        <div className="flex flex-col gap-4">
          <div
            role="radiogroup"
            aria-label="Orbit Bar position"
            className="grid grid-cols-1 gap-2.5 sm:grid-cols-3"
          >
            {ANCHOR_OPTIONS.map((opt) => {
              const isSelected = position.anchor === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  onClick={() => onChange({ anchor: opt.id })}
                  className={cn(
                    'flex flex-col items-center justify-center gap-2.5 rounded-lg border px-3 py-3.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    isSelected
                      ? 'border-accent bg-accent-soft text-text-primary'
                      : 'border-border-subtle bg-bg text-text-secondary hover:border-border-strong hover:text-text-primary',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-8 w-14 items-start rounded-sm border p-1',
                      opt.alignClass,
                      isSelected
                        ? 'border-accent-border bg-surface-elevated'
                        : 'border-border-strong bg-surface',
                    )}
                  >
                    <span
                      className={cn(
                        'h-1.5 w-4 rounded-pill',
                        isSelected ? 'bg-accent' : 'bg-text-muted',
                      )}
                    />
                  </span>
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          <OrbitBarSlider
            id="orbit-bar-horizontal-offset"
            label="Horizontal offset"
            value={position.horizontalOffset}
            min={ORBIT_BAR_LIMITS.horizontalOffset.min}
            max={ORBIT_BAR_LIMITS.horizontalOffset.max}
            unit="px"
            onChange={(horizontalOffset) => onChange({ horizontalOffset })}
          />

          <OrbitBarSlider
            id="orbit-bar-vertical-offset"
            label="Vertical offset"
            value={position.verticalOffset}
            min={ORBIT_BAR_LIMITS.verticalOffset.min}
            max={ORBIT_BAR_LIMITS.verticalOffset.max}
            unit="px"
            onChange={(verticalOffset) => onChange({ verticalOffset })}
          />

          <p className="text-xs leading-relaxed text-text-muted">
            Offsets start at the selected alignment. The bar stays within the desktop edges.
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Columns3 size={16} strokeWidth={1.85} />}
          title="Expanded panel"
        />

        <div className="flex flex-col gap-4">
          <ThemeToggleSwitch
            id="orbit-bar-adaptive-positioning"
            label="Adaptive positioning"
            description="Expand downward and scroll when space is limited."
            checked={position.adaptivePositioning}
            onChange={(adaptivePositioning) => onChange({ adaptivePositioning })}
          />

          <div className="border-t border-border-subtle pt-4">
            <ThemeToggleSwitch
              id="orbit-bar-always-on-top"
              label="Always on top"
              description={
                alwaysOnTopSupported
                  ? 'Keep the floating native Orbit Bar window above other apps.'
                  : 'Preference is saved and applied automatically when a dedicated native Orbit Bar window is active.'
              }
              checked={position.alwaysOnTop}
              onChange={(alwaysOnTop) => onChange({ alwaysOnTop })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
