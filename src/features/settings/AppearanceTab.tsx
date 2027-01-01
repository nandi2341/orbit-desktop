import { ChevronRight, Paintbrush } from 'lucide-react';
import { getDisplayThemeName, useThemeStore } from '../../stores/themeStore.ts';
import { ThemeToggleSwitch } from '../theme-studio/components/ThemeToggleSwitch.tsx';

export interface AppearanceTabProps {
  onOpenThemeStudio: () => void;
}

/**
 * Settings > Appearance tab aligned with `design/reference/08-theme-studio/appearance.jpg`.
 */
export function AppearanceTab({ onOpenThemeStudio }: AppearanceTabProps) {
  const activeThemeId = useThemeStore((s) => s.activeThemeId);
  const themeMode = useThemeStore((s) => s.themeMode);
  const resolvedMode = useThemeStore((s) => s.mode);
  const customThemes = useThemeStore((s) => s.customThemes);
  const mountainBackdrop = useThemeStore((s) => s.mountainBackdrop);
  const reduceTransparency = useThemeStore((s) => s.reduceTransparency);
  const reduceMotion = useThemeStore((s) => s.reduceMotion);

  const setMountainBackdrop = useThemeStore((s) => s.setMountainBackdrop);
  const setReduceTransparency = useThemeStore((s) => s.setReduceTransparency);
  const setReduceMotion = useThemeStore((s) => s.setReduceMotion);

  const activeThemeName = getDisplayThemeName(activeThemeId, customThemes);
  const modeLabel =
    themeMode === 'system'
      ? `System (${resolvedMode}) appearance`
      : `${resolvedMode === 'dark' ? 'Dark' : 'Light'} appearance`;

  return (
    <section className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
      <div className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-4">
        <Paintbrush size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-text-primary">Appearance</h3>
      </div>

      <div className="divide-y divide-border-subtle px-5">
        <button
          type="button"
          onClick={onOpenThemeStudio}
          className="flex w-full items-center justify-between gap-4 py-4 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-text-primary">Theme Studio</span>
            <span className="text-xs text-text-muted">
              {activeThemeName} · {modeLabel}
            </span>
          </span>
          <ChevronRight
            size={16}
            strokeWidth={1.9}
            className="shrink-0 text-text-secondary"
            aria-hidden="true"
          />
        </button>

        <div className="py-4">
          <ThemeToggleSwitch
            id="appearance-mountain-backdrop"
            checked={mountainBackdrop}
            onChange={(enabled) => {
              void setMountainBackdrop(enabled);
            }}
            label="Mountain backdrop"
            description="Show the landscape behind your workspace."
          />
        </div>

        <div className="py-4">
          <ThemeToggleSwitch
            id="appearance-reduce-transparency"
            checked={reduceTransparency}
            onChange={(enabled) => {
              void setReduceTransparency(enabled);
            }}
            label="Reduce transparency"
            description="Use solid surfaces instead of translucent glass."
          />
        </div>

        <div className="py-4">
          <ThemeToggleSwitch
            id="appearance-reduce-motion"
            checked={reduceMotion}
            onChange={(enabled) => {
              void setReduceMotion(enabled);
            }}
            label="Reduce motion"
            description="Minimize transitions and movement in ORBIT."
          />
        </div>
      </div>
    </section>
  );
}
