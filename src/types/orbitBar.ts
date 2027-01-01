export type OrbitBarPresetId =
  | 'minimal'
  | 'productivity'
  | 'media'
  | 'full'
  | 'custom';

export type OrbitBarSize = 'compact' | 'default' | 'expanded' | 'custom';

export type OrbitBarPositionAnchor = 'top-left' | 'top-center' | 'top-right';

export type OrbitBarModuleId =
  | 'logo'
  | 'focus'
  | 'music'
  | 'datetime'
  | 'tasks'
  | 'calendar'
  | 'notifications'
  | 'system';

export type OrbitBarModuleMode = 'detailed' | 'compact' | 'expanded-only';

export type OrbitBarExpandOn = 'click' | 'hover';

export type OrbitBarAutoCollapse = 'never' | '5s' | '10s' | '30s';

export type OrbitBarAnimationSpeed = 'fast' | 'default' | 'slow';

export type OrbitBarNotificationVisibility =
  | 'always'
  | 'unread-only'
  | 'expanded-only';

export interface OrbitBarAppearanceConfig {
  barSize: OrbitBarSize;
  themeOverride: string;
  accentColor: string | null;
  transparency: number;
  glassIntensity: number;
  blurIntensity: number;
  borderRadius: number;
  shadowIntensity: number;
  backgroundTint: string | null;
  showBorder: boolean;
}

export interface OrbitBarPositionConfig {
  anchor: OrbitBarPositionAnchor;
  horizontalOffset: number;
  verticalOffset: number;
  adaptivePositioning: boolean;
  alwaysOnTop: boolean;
}

export interface OrbitBarModuleEntry {
  id: OrbitBarModuleId;
  enabled: boolean;
  mode: OrbitBarModuleMode;
}

export interface OrbitBarBehaviorConfig {
  expandOn: OrbitBarExpandOn;
  collapseOnOutsideClick: boolean;
  collapseOnEscape: boolean;
  autoCollapseAfter: OrbitBarAutoCollapse;
  keepOpenWhileUsingControls: boolean;
  closeAfterQuickAction: boolean;
  enableTransitions: boolean;
  animationSpeed: OrbitBarAnimationSpeed;
  pauseAnimationsWhenIdle: boolean;
  pauseAllAnimations: boolean;
  reducedMotion: boolean;
  reducedTransparency: boolean;
  compactVisualMode: boolean;
}

export interface OrbitBarIntegrationConfig {
  focusShowTimer: boolean;
  focusSessionStatus: boolean;
  focusRemainingTime: boolean;
  focusQuickAccess: boolean;
  musicShowIndicator: boolean;
  musicCurrentTrack: boolean;
  musicPlaybackState: boolean;
  musicQuickControls: boolean;
  tasksTodaySummary: boolean;
  tasksOpenFromSummary: boolean;
  calendarNextEvent: boolean;
  calendarShortcutAccess: boolean;
  notificationsShowIndicator: boolean;
  notificationsVisibility: OrbitBarNotificationVisibility;
  widgetsManageActive: boolean;
  widgetsShowHideAll: boolean;
  widgetsArrangeDesktop: boolean;
}

export interface OrbitBarConfig {
  activePreset: OrbitBarPresetId;
  appearance: OrbitBarAppearanceConfig;
  position: OrbitBarPositionConfig;
  modules: OrbitBarModuleEntry[];
  behavior: OrbitBarBehaviorConfig;
  integration: OrbitBarIntegrationConfig;
}

export interface OrbitBarSettingsRecord {
  config: OrbitBarConfig;
  updatedAt: string;
  alwaysOnTopSupported: boolean;
}

export type OrbitBarSettingsSubTabId =
  | 'appearance'
  | 'position'
  | 'modules'
  | 'behavior'
  | 'integration';
