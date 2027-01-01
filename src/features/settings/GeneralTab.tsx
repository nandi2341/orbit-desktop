import { useEffect, useState } from 'react';
import { ArrowRight, Check, Pencil, SlidersHorizontal, X } from 'lucide-react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import { ThemeToggleSwitch } from '../theme-studio/components/ThemeToggleSwitch.tsx';

export interface GeneralTabProps {
  onOpenOrbitBarSettings: () => void;
  onOpenWidgetCenter: () => void;
}

/**
 * Settings > General tab aligned with `design/reference/09-desktop-customization/general.jpg`.
 */
export function GeneralTab({
  onOpenOrbitBarSettings,
  onOpenWidgetCenter,
}: GeneralTabProps) {
  const general = useDesktopCustomizationStore((s) => s.general);
  const updateGeneral = useDesktopCustomizationStore((s) => s.updateGeneral);

  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(general.displayName);

  useEffect(() => {
    setNameDraft(general.displayName);
  }, [general.displayName]);

  const initial = (general.displayName.trim()[0] ?? 'O').toUpperCase();

  function handleSaveName() {
    const trimmed = nameDraft.trim();
    if (!trimmed) return;
    void updateGeneral({ displayName: trimmed });
    setEditingName(false);
  }

  return (
    <section className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
      <div className="flex items-center gap-2.5 border-b border-border-subtle px-5 py-4">
        <SlidersHorizontal size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-text-primary">General</h3>
      </div>

      <div className="divide-y divide-border-subtle px-5">
        {/* Profile summary row */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span
              aria-hidden="true"
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-pill border border-accent-border bg-accent-soft text-sm font-semibold text-accent"
            >
              {initial}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              {editingName ? (
                <div className="flex items-center gap-1.5">
                  <label htmlFor="general-display-name-input" className="sr-only">
                    Display name
                  </label>
                  <input
                    id="general-display-name-input"
                    type="text"
                    value={nameDraft}
                    maxLength={64}
                    onChange={(event) => setNameDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') handleSaveName();
                      if (event.key === 'Escape') {
                        setNameDraft(general.displayName);
                        setEditingName(false);
                      }
                    }}
                    className="h-7 rounded-md border border-border bg-bg px-2 text-xs font-medium text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                  />
                  <button
                    type="button"
                    aria-label="Save display name"
                    onClick={handleSaveName}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-accent hover:bg-accent/20 focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <Check size={13} strokeWidth={2.4} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Cancel display name edit"
                    onClick={() => {
                      setNameDraft(general.displayName);
                      setEditingName(false);
                    }}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-bg text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <X size={13} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <span className="truncate text-sm font-semibold text-text-primary">
                  {general.displayName}
                </span>
              )}
              <span className="truncate text-xs text-text-muted">
                {general.workspaceLabel}
              </span>
            </div>
          </div>

          {!editingName ? (
            <button
              type="button"
              onClick={() => {
                setNameDraft(general.displayName);
                setEditingName(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-bg px-2.5 py-1.5 text-xs font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <Pencil size={12} strokeWidth={1.9} aria-hidden="true" />
              <span>Edit name</span>
            </button>
          ) : null}
        </div>

        {/* Show Orbit Bar */}
        <div className="py-4">
          <ThemeToggleSwitch
            id="general-show-orbit-bar"
            checked={general.showOrbitBar}
            onChange={(checked) => {
              void updateGeneral({ showOrbitBar: checked });
            }}
            label="Show Orbit Bar"
            description="Show quick controls at the top of the workspace."
          />
        </div>

        {/* Orbit Bar settings shortcut */}
        <button
          type="button"
          onClick={onOpenOrbitBarSettings}
          className="flex w-full items-center justify-between gap-4 py-4 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-text-primary">Orbit Bar settings</span>
            <span className="text-xs text-text-muted">
              Customize appearance, position, modules, and interactions.
            </span>
          </span>
          <ArrowRight
            size={16}
            strokeWidth={1.9}
            className="shrink-0 text-text-secondary"
            aria-hidden="true"
          />
        </button>

        {/* Widget Center shortcut */}
        <button
          type="button"
          onClick={onOpenWidgetCenter}
          className="flex w-full items-center justify-between gap-4 py-4 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-sm font-medium text-text-primary">Widget Center</span>
            <span className="text-xs text-text-muted">
              Manage desktop widgets, appearance, and layouts.
            </span>
          </span>
          <ArrowRight
            size={16}
            strokeWidth={1.9}
            className="shrink-0 text-text-secondary"
            aria-hidden="true"
          />
        </button>

        {/* Focus widget */}
        <div className="py-4">
          <ThemeToggleSwitch
            id="general-focus-widget"
            checked={general.focusWidget}
            onChange={(checked) => {
              void updateGeneral({ focusWidget: checked });
            }}
            label="Focus widget"
            description="Keep the timer visible across pages."
          />
        </div>

        {/* Music widget */}
        <div className="py-4">
          <ThemeToggleSwitch
            id="general-music-widget"
            checked={general.musicWidget}
            onChange={(checked) => {
              void updateGeneral({ musicWidget: checked });
            }}
            label="Music widget"
            description="Keep playback controls visible across pages."
          />
        </div>
      </div>
    </section>
  );
}
