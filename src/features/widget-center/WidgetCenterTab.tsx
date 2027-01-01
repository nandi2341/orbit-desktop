import { useEffect } from 'react';
import {
  AlertCircle,
  EyeOff,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Monitor,
  Palette,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useHabitsStore } from '../../stores/habitsStore.ts';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type { WidgetCenterSubTabId } from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import { ActiveWidgetsSubTab } from './ActiveWidgetsSubTab.tsx';
import { WidgetAppearanceSubTab } from './WidgetAppearanceSubTab.tsx';
import { WidgetBehaviorSubTab } from './WidgetBehaviorSubTab.tsx';
import { getWidgetCenterCounts } from './widgetCenterConfig.ts';
import { WidgetConfigureModal } from './WidgetConfigureModal.tsx';
import { WidgetLayoutsSubTab } from './WidgetLayoutsSubTab.tsx';
import { WidgetLibrarySubTab } from './WidgetLibrarySubTab.tsx';

interface SubTabDef {
  id: WidgetCenterSubTabId;
  label: string;
  icon: typeof LayoutGrid;
}

const SUB_TABS: readonly SubTabDef[] = [
  { id: 'library', label: 'Widget Library', icon: LayoutGrid },
  { id: 'active', label: 'Active Widgets', icon: Layers },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'behavior', label: 'Behavior', icon: SlidersHorizontal },
  { id: 'layouts', label: 'Layouts', icon: LayoutTemplate },
];

export interface WidgetCenterTabProps {
  onOpenThemeStudio?: () => void;
}

export function WidgetCenterTab({ onOpenThemeStudio }: WidgetCenterTabProps) {
  const config = useWidgetCenterStore((s) => s.config);
  const activeSubTab = useWidgetCenterStore((s) => s.activeSubTab);
  const setActiveSubTab = useWidgetCenterStore((s) => s.setActiveSubTab);
  const openArrangeOverlay = useWidgetCenterStore((s) => s.openArrangeOverlay);
  const configureWidgetId = useWidgetCenterStore((s) => s.configureWidgetId);
  const closeConfigureModal = useWidgetCenterStore((s) => s.closeConfigureModal);
  const error = useWidgetCenterStore((s) => s.error);
  const clearError = useWidgetCenterStore((s) => s.clearError);
  const habitsOverview = useHabitsStore((s) => s.overview);
  const loadHabitsOverview = useHabitsStore((s) => s.loadOverview);

  const counts = getWidgetCenterCounts(config);

  // Ensure habits store is hydrated once when viewing Widget Center previews.
  useEffect(() => {
    if (habitsOverview === null) {
      void loadHabitsOverview();
    }
  }, [habitsOverview, loadHabitsOverview]);

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h3 className="text-[20px] leading-tight font-bold tracking-[-0.02em] text-text-primary">
            Widget Center
          </h3>
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-text-secondary tabular-nums">
            <span className="inline-flex items-center gap-1.5">
              <LayoutGrid size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>{counts.available} available</span>
            </span>
            <span aria-hidden="true" className="text-border-strong">|</span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-2 w-2 rounded-pill bg-ready" />
              <span>{counts.active} active</span>
            </span>
            <span aria-hidden="true" className="text-border-strong">|</span>
            <span className="inline-flex items-center gap-1.5">
              <EyeOff size={13} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
              <span>{counts.hidden} hidden</span>
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={openArrangeOverlay}
          className="inline-flex h-9 items-center gap-2 rounded-md bg-accent px-4 text-xs font-semibold text-text-on-accent transition-colors hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <Monitor size={14} strokeWidth={2} aria-hidden="true" />
          <span>Arrange widgets</span>
        </button>
      </div>

      {/* Sub-tab navigation */}
      <div className="border-b border-border-subtle">
        <div
          role="tablist"
          aria-label="Widget Center sections"
          className="flex items-center gap-1 overflow-x-auto pb-px"
        >
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveSubTab(tab.id)}
                className={cn(
                  'relative inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring',
                  isActive
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary',
                )}
              >
                <Icon
                  size={14}
                  strokeWidth={isActive ? 2 : 1.75}
                  className={cn(isActive ? 'text-accent' : 'text-text-muted')}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="inline-flex h-6 w-6 items-center justify-center rounded-sm hover:bg-surface-hover"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Active sub-tab panel */}
      <div role="tabpanel" className="min-w-0">
        {activeSubTab === 'library' ? (
          <WidgetLibrarySubTab />
        ) : activeSubTab === 'active' ? (
          <ActiveWidgetsSubTab />
        ) : activeSubTab === 'appearance' ? (
          <WidgetAppearanceSubTab onOpenThemeStudio={onOpenThemeStudio} />
        ) : activeSubTab === 'behavior' ? (
          <WidgetBehaviorSubTab />
        ) : (
          <WidgetLayoutsSubTab />
        )}
      </div>

      <WidgetConfigureModal
        widgetId={configureWidgetId}
        onClose={closeConfigureModal}
      />
    </div>
  );
}
