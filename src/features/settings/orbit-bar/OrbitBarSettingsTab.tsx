import { useState } from 'react';
import {
  AlertCircle,
  Layers,
  LayoutGrid,
  Move,
  Palette,
  Sparkles,
} from 'lucide-react';
import { useAppStore } from '../../../stores/appStore.ts';
import { useOrbitBarStore } from '../../../stores/orbitBarStore.ts';
import { useThemeStore } from '../../../stores/themeStore.ts';
import type { OrbitBarSettingsSubTabId } from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';
import { AppearanceSubTab } from './AppearanceSubTab.tsx';
import { BehaviorInteractionSubTab } from './BehaviorInteractionSubTab.tsx';
import { ContentModulesSubTab } from './ContentModulesSubTab.tsx';
import { IntegrationSubTab } from './IntegrationSubTab.tsx';
import { OrbitBarLivePreview } from './OrbitBarLivePreview.tsx';
import { PositionLayoutSubTab } from './PositionLayoutSubTab.tsx';

export interface OrbitBarSettingsTabProps {
  onOpenThemeStudio: () => void;
  onOpenNotificationsSettings: () => void;
  onOpenWidgetCenter: () => void;
}

const SUB_TABS: readonly {
  id: OrbitBarSettingsSubTabId;
  label: string;
  icon: typeof Palette;
}[] = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'position', label: 'Position & Layout', icon: Move },
  { id: 'modules', label: 'Content & Modules', icon: Layers },
  { id: 'behavior', label: 'Behavior & Interaction', icon: Sparkles },
  { id: 'integration', label: 'Integration', icon: LayoutGrid },
];

export function OrbitBarSettingsTab({
  onOpenThemeStudio,
  onOpenNotificationsSettings,
  onOpenWidgetCenter,
}: OrbitBarSettingsTabProps) {
  const [subTab, setSubTab] = useState<OrbitBarSettingsSubTabId>('appearance');
  const [justApplied, setJustApplied] = useState(false);

  const navigate = useAppStore((s) => s.navigate);
  const customThemes = useThemeStore((s) => s.customThemes);

  const draftConfig = useOrbitBarStore((s) => s.draftConfig);
  const alwaysOnTopSupported = useOrbitBarStore((s) => s.alwaysOnTopSupported);
  const isDirty = useOrbitBarStore((s) => s.isDirty);
  const saving = useOrbitBarStore((s) => s.saving);
  const error = useOrbitBarStore((s) => s.error);

  const selectPreset = useOrbitBarStore((s) => s.selectPreset);
  const updateDraftAppearance = useOrbitBarStore((s) => s.updateDraftAppearance);
  const updateDraftPosition = useOrbitBarStore((s) => s.updateDraftPosition);
  const resetDraftPosition = useOrbitBarStore((s) => s.resetDraftPosition);
  const updateDraftBehavior = useOrbitBarStore((s) => s.updateDraftBehavior);
  const updateDraftIntegration = useOrbitBarStore((s) => s.updateDraftIntegration);
  const toggleDraftModule = useOrbitBarStore((s) => s.toggleDraftModule);
  const setDraftModuleMode = useOrbitBarStore((s) => s.setDraftModuleMode);
  const moveDraftModule = useOrbitBarStore((s) => s.moveDraftModule);
  const resetDraft = useOrbitBarStore((s) => s.resetDraft);
  const applyDraft = useOrbitBarStore((s) => s.applyDraft);
  const clearError = useOrbitBarStore((s) => s.clearError);

  async function handleApply() {
    try {
      await applyDraft();
      setJustApplied(true);
      window.setTimeout(() => setJustApplied(false), 1800);
    } catch {
      // Error surfaced via store alert banner.
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-5 pb-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-lg font-bold tracking-[-0.02em] text-text-primary">
          Orbit Bar
        </h3>
        <p className="text-xs text-text-secondary">
          Customize the look and behavior of your floating control bar.
        </p>
      </div>

      {/* 5 Horizontal sub-tabs */}
      <div
        role="tablist"
        aria-label="Orbit Bar settings sections"
        className="flex items-center gap-1 overflow-x-auto border-b border-border-subtle pb-px"
      >
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSubTab(tab.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring',
                isActive
                  ? 'border-accent text-text-primary'
                  : 'border-transparent text-text-secondary hover:text-text-primary',
              )}
            >
              <Icon
                size={14}
                strokeWidth={isActive ? 2 : 1.8}
                className={isActive ? 'text-accent' : 'text-text-muted'}
                aria-hidden="true"
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            className="shrink-0 text-xs font-medium underline underline-offset-2"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* 2-column layout: 46% settings / 54% sticky live preview */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,46fr)_minmax(0,54fr)]">
        <div role="tabpanel" className="min-w-0">
          {subTab === 'appearance' ? (
            <AppearanceSubTab
              appearance={draftConfig.appearance}
              customThemes={customThemes}
              onChange={updateDraftAppearance}
              onOpenThemeStudio={onOpenThemeStudio}
            />
          ) : subTab === 'position' ? (
            <PositionLayoutSubTab
              position={draftConfig.position}
              alwaysOnTopSupported={alwaysOnTopSupported}
              onChange={updateDraftPosition}
              onResetPosition={resetDraftPosition}
            />
          ) : subTab === 'modules' ? (
            <ContentModulesSubTab
              modules={draftConfig.modules}
              onToggleModule={toggleDraftModule}
              onChangeMode={setDraftModuleMode}
              onMoveModule={moveDraftModule}
            />
          ) : subTab === 'behavior' ? (
            <BehaviorInteractionSubTab
              behavior={draftConfig.behavior}
              onChange={updateDraftBehavior}
            />
          ) : (
            <IntegrationSubTab
              integration={draftConfig.integration}
              onChange={updateDraftIntegration}
              onOpenNotificationsSettings={onOpenNotificationsSettings}
              onOpenWidgetCenter={() => {
                onOpenWidgetCenter();
                navigate('widgets');
              }}
            />
          )}
        </div>

        <div className="min-w-0 xl:sticky xl:top-4">
          <OrbitBarLivePreview
            draftConfig={draftConfig}
            isDirty={isDirty}
            saving={saving}
            justApplied={justApplied}
            onSelectPreset={selectPreset}
            onReset={resetDraft}
            onApply={() => {
              void handleApply();
            }}
          />
        </div>
      </div>
    </div>
  );
}
