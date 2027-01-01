export type WidgetId =
  | 'clock-date'
  | 'calendar'
  | 'notes'
  | 'tasks'
  | 'music-player'
  | 'focus-timer'
  | 'habits'
  | 'system-monitor'
  | 'orbit-singularity';

export type WidgetVisualStyle = 'glass' | 'solid' | 'minimal';

export type WidgetSize = 'small' | 'medium' | 'large';

export type WidgetCenterResetSection = 'appearance' | 'positions' | 'all';

export type WidgetCenterSubTabId =
  | 'library'
  | 'active'
  | 'appearance'
  | 'behavior'
  | 'layouts';

export type WidgetLibraryFilter = 'all' | 'active' | 'inactive' | 'hidden';

export type WidgetLibraryViewMode = 'grid' | 'list';

export type WidgetPresenceStatus = 'active' | 'hidden' | 'inactive';

export interface WidgetAppearanceSettings {
  appearanceSource: string;
  visualStyle: WidgetVisualStyle;
  widgetSize: WidgetSize;
  opacity: number;
  glassTransparency: number;
  backgroundIntensity: number;
  borderRadius: number;
  shadowIntensity: number;
  accentColor: string | null;
  backgroundTint: string | null;
}

export interface WidgetStyleOverride {
  visualStyle: WidgetVisualStyle | null;
  opacity: number | null;
  glassTransparency: number | null;
  backgroundIntensity: number | null;
  borderRadius: number | null;
  shadowIntensity: number | null;
  accentColor: string | null;
  backgroundTint: string | null;
}

export interface WidgetPlacement {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
  x: number;
  y: number;
  customStyle: WidgetStyleOverride | null;
}

export interface WidgetBehaviorSettings {
  showWidgets: boolean;
  startWithWindows: boolean;
  alwaysOnTop: boolean;
  lockPosition: boolean;
  rememberPositions: boolean;
  snapToEdges: boolean;
  hideInFullscreen: boolean;
  clickThroughMode: boolean;
  pauseAnimations: boolean;
  reducedVisualEffects: boolean;
  ecoMode: boolean;
  reducedRefreshActivity: boolean;
}

export interface WidgetLayoutSlot {
  id: WidgetId;
  visible: boolean;
  size: WidgetSize;
  x: number;
  y: number;
}

export interface WidgetLayoutProfile {
  id: string;
  name: string;
  builtIn: boolean;
  slots: WidgetLayoutSlot[];
}

export interface WidgetCenterConfig {
  appearance: WidgetAppearanceSettings;
  behavior: WidgetBehaviorSettings;
  activeWidgets: WidgetPlacement[];
  activeLayoutId: string;
  layouts: WidgetLayoutProfile[];
}

export interface WidgetCenterSettingsRecord {
  config: WidgetCenterConfig;
  updatedAt: string;
  alwaysOnTopSupported: boolean;
  startWithWindowsSupported: boolean;
  clickThroughSupported: boolean;
}

export interface WidgetCatalogItem {
  id: WidgetId;
  title: string;
  description: string;
  defaultSize: WidgetSize;
  defaultX: number;
  defaultY: number;
  previewTintHex: string;
  previewTintAltHex: string;
  accentHex: string;
  toneToken: 'info' | 'accent-secondary' | 'warning' | 'ready' | 'danger' | 'accent';
}

export interface WidgetSwatchOption {
  id: string;
  label: string;
  value: string | null;
}
