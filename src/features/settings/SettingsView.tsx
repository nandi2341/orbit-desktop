import { useEffect, useState } from 'react';
import {
  Bell,
  Info,
  LayoutGrid,
  MonitorSmartphone,
  Paintbrush,
  Palette,
  PanelTop,
  SlidersHorizontal,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore.ts';
import { cn } from '../../utils/cn.ts';
import { ThemeStudioTab } from '../theme-studio/ThemeStudioTab.tsx';
import { DesktopCustomizationTab } from '../desktop-customization/DesktopCustomizationTab.tsx';
import { WidgetCenterTab } from '../widget-center/WidgetCenterTab.tsx';
import { AboutOrbitTab } from './AboutOrbitTab.tsx';
import { AppearanceTab } from './AppearanceTab.tsx';
import { GeneralTab } from './GeneralTab.tsx';
import { NotificationsTab } from './NotificationsTab.tsx';
import { OrbitBarSettingsTab } from './orbit-bar/OrbitBarSettingsTab.tsx';

export type SettingsTabId =
  | 'general'
  | 'appearance'
  | 'theme-studio'
  | 'orbit-bar'
  | 'desktop-customization'
  | 'widget-center'
  | 'notifications'
  | 'about';

interface SettingsTabDef {
  id: SettingsTabId;
  label: string;
  icon: typeof SlidersHorizontal;
  phaseNote?: string;
  description?: string;
}

const SETTINGS_TABS: readonly SettingsTabDef[] = [
  { id: 'general', label: 'General', icon: SlidersHorizontal },
  { id: 'appearance', label: 'Appearance', icon: Paintbrush },
  { id: 'theme-studio', label: 'Theme Studio', icon: Palette },
  { id: 'orbit-bar', label: 'Orbit Bar', icon: PanelTop },
  { id: 'desktop-customization', label: 'Desktop Customization', icon: MonitorSmartphone },
  {
    id: 'widget-center',
    label: 'Widget Center',
    icon: LayoutGrid,
  },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'about', label: 'About ORBIT', icon: Info },
];

export interface SettingsViewProps {
  initialTab?: SettingsTabId;
}

/**
 * Phase 9 Settings shell hosting Appearance, Theme Studio, and calm placeholders for upcoming tabs.
 */
export function SettingsView({ initialTab = 'appearance' }: SettingsViewProps) {
  const [activeTab, setActiveTab] = useState<SettingsTabId>(initialTab);
  const pendingSettingsTab = useAppStore((s) => s.pendingSettingsTab);
  const consumePendingSettingsTab = useAppStore((s) => s.consumePendingSettingsTab);
  const currentMeta = SETTINGS_TABS.find((t) => t.id === activeTab) ?? SETTINGS_TABS[1];

  useEffect(() => {
    if (!pendingSettingsTab) return;
    if (SETTINGS_TABS.some((t) => t.id === pendingSettingsTab)) {
      setActiveTab(pendingSettingsTab as SettingsTabId);
    }
    consumePendingSettingsTab();
  }, [pendingSettingsTab, consumePendingSettingsTab]);

  return (
    <div className="flex w-full max-w-[1280px] min-w-0 flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[24px] leading-tight font-bold tracking-[-0.02em] text-text-primary">
          Settings
        </h2>
        <p className="text-sm text-text-secondary">Personalize your workspace.</p>
      </div>

      {/* Horizontal navigation tabs */}
      <nav aria-label="Settings sections" className="border-b border-border-subtle">
        <div
          role="tablist"
          aria-label="Settings tabs"
          className="flex items-center gap-1 overflow-x-auto pb-px"
        >
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'relative inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2.5 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring',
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
      </nav>

      {/* Active tab panel */}
      <div role="tabpanel" className="w-full min-w-0">
        {activeTab === 'general' ? (
          <GeneralTab
            onOpenOrbitBarSettings={() => setActiveTab('orbit-bar')}
            onOpenWidgetCenter={() => setActiveTab('widget-center')}
          />
        ) : activeTab === 'appearance' ? (
          <AppearanceTab onOpenThemeStudio={() => setActiveTab('theme-studio')} />
        ) : activeTab === 'theme-studio' ? (
          <ThemeStudioTab />
        ) : activeTab === 'orbit-bar' ? (
          <OrbitBarSettingsTab
            onOpenThemeStudio={() => setActiveTab('theme-studio')}
            onOpenNotificationsSettings={() => setActiveTab('notifications')}
            onOpenWidgetCenter={() => setActiveTab('widget-center')}
          />
        ) : activeTab === 'desktop-customization' ? (
          <DesktopCustomizationTab />
        ) : activeTab === 'widget-center' ? (
          <WidgetCenterTab onOpenThemeStudio={() => setActiveTab('theme-studio')} />
        ) : activeTab === 'notifications' ? (
          <NotificationsTab />
        ) : activeTab === 'about' ? (
          <AboutOrbitTab />
        ) : (
          <section className="rounded-xl border border-border-subtle bg-surface px-6 py-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <currentMeta.icon
                  size={17}
                  strokeWidth={1.85}
                  className="text-accent"
                  aria-hidden="true"
                />
                <h3 className="text-base font-semibold text-text-primary">
                  {currentMeta.label}
                </h3>
              </div>
              {currentMeta.phaseNote ? (
                <span className="rounded-sm border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-text-muted">
                  {currentMeta.phaseNote}
                </span>
              ) : null}
            </div>
            <p className="mt-2 max-w-[65ch] text-sm leading-relaxed text-text-secondary">
              {currentMeta.description}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
