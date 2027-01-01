import { MousePointerClick, Zap } from 'lucide-react';
import { ThemeToggleSwitch } from '../../theme-studio/components/ThemeToggleSwitch.tsx';
import type {
  OrbitBarAnimationSpeed,
  OrbitBarAutoCollapse,
  OrbitBarBehaviorConfig,
  OrbitBarExpandOn,
} from '../../../types/orbitBar.ts';
import { OrbitBarCardHeader, OrbitBarSelect } from './OrbitBarControls.tsx';

export interface BehaviorInteractionSubTabProps {
  behavior: OrbitBarBehaviorConfig;
  onChange: (patch: Partial<OrbitBarBehaviorConfig>) => void;
}

const EXPAND_ON_OPTIONS: readonly { value: OrbitBarExpandOn; label: string }[] = [
  { value: 'click', label: 'Click' },
  { value: 'hover', label: 'Hover' },
];

const AUTO_COLLAPSE_OPTIONS: readonly {
  value: OrbitBarAutoCollapse;
  label: string;
}[] = [
  { value: 'never', label: 'Never' },
  { value: '5s', label: '5s' },
  { value: '10s', label: '10s' },
  { value: '30s', label: '30s' },
];

const ANIMATION_SPEED_OPTIONS: readonly {
  value: OrbitBarAnimationSpeed;
  label: string;
}[] = [
  { value: 'fast', label: 'Fast' },
  { value: 'default', label: 'Default' },
  { value: 'slow', label: 'Slow' },
];

export function BehaviorInteractionSubTab({
  behavior,
  onChange,
}: BehaviorInteractionSubTabProps) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Expansion & collapse */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<MousePointerClick size={16} strokeWidth={1.85} />}
          title="Expansion & collapse"
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <OrbitBarSelect
              id="orbit-bar-expand-on"
              label="Expand on"
              value={behavior.expandOn}
              options={EXPAND_ON_OPTIONS}
              onChange={(expandOn) => onChange({ expandOn })}
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-collapse-outside"
              label="Collapse when clicking outside"
              checked={behavior.collapseOnOutsideClick}
              onChange={(collapseOnOutsideClick) =>
                onChange({ collapseOnOutsideClick })
              }
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-collapse-escape"
              label="Collapse with Escape"
              checked={behavior.collapseOnEscape}
              onChange={(collapseOnEscape) => onChange({ collapseOnEscape })}
            />
          </div>

          <div className="py-3.5">
            <OrbitBarSelect
              id="orbit-bar-auto-collapse"
              label="Auto-collapse after"
              value={behavior.autoCollapseAfter}
              options={AUTO_COLLAPSE_OPTIONS}
              onChange={(autoCollapseAfter) => onChange({ autoCollapseAfter })}
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-keep-open-controls"
              label="Keep open while using controls"
              description="Stay expanded after timer and playback actions."
              checked={behavior.keepOpenWhileUsingControls}
              onChange={(keepOpenWhileUsingControls) =>
                onChange({ keepOpenWhileUsingControls })
              }
            />
          </div>

          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-close-quick-action"
              label="Close after a quick action"
              description="Collapse when opening a workspace. Dialogs take focus automatically."
              checked={behavior.closeAfterQuickAction}
              onChange={(closeAfterQuickAction) =>
                onChange({ closeAfterQuickAction })
              }
            />
          </div>
        </div>
      </section>

      {/* Motion & accessibility */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Zap size={16} strokeWidth={1.85} />}
          title="Motion & accessibility"
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-enable-transitions"
              label="Enable transitions"
              checked={behavior.enableTransitions}
              onChange={(enableTransitions) => onChange({ enableTransitions })}
            />
          </div>

          <div className="py-3.5">
            <OrbitBarSelect
              id="orbit-bar-animation-speed"
              label="Animation speed"
              value={behavior.animationSpeed}
              options={ANIMATION_SPEED_OPTIONS}
              onChange={(animationSpeed) => onChange({ animationSpeed })}
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-pause-idle"
              label="Pause animations when idle"
              description="Freeze the music indicator after five seconds of inactivity."
              checked={behavior.pauseAnimationsWhenIdle}
              onChange={(pauseAnimationsWhenIdle) =>
                onChange({ pauseAnimationsWhenIdle })
              }
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-pause-all"
              label="Pause all animations"
              checked={behavior.pauseAllAnimations}
              onChange={(pauseAllAnimations) => onChange({ pauseAllAnimations })}
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-reduced-motion"
              label="Reduced motion"
              description="Remove movement and animated transitions."
              checked={behavior.reducedMotion}
              onChange={(reducedMotion) => onChange({ reducedMotion })}
            />
          </div>

          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-reduced-transparency"
              label="Reduced transparency"
              description="Use solid matte surfaces for maximum readability."
              checked={behavior.reducedTransparency}
              onChange={(reducedTransparency) => onChange({ reducedTransparency })}
            />
          </div>

          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-bar-compact-visual"
              label="Compact visual mode"
              description="Limit the pill to one item and simplify expanded controls."
              checked={behavior.compactVisualMode}
              onChange={(compactVisualMode) => onChange({ compactVisualMode })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
