export type CursorPackId =
  | 'orbital-glass'
  | 'singularity'
  | 'aurora'
  | 'minimal-orbit';

export type CursorStateId =
  | 'default'
  | 'link'
  | 'text'
  | 'busy'
  | 'working'
  | 'precision'
  | 'move'
  | 'horizontal'
  | 'vertical'
  | 'diagonal';

export type CursorPreviewBg = 'dark' | 'light' | 'contrast';

export type SingularityPresetId =
  | 'standard'
  | 'quiet'
  | 'deep-space'
  | 'aurora-core'
  | 'minimal-horizon'
  | 'custom';

export type SingularityActivityState =
  | 'idle'
  | 'focus-active'
  | 'music-playing'
  | 'task-completed'
  | 'notification-available';

export type DesktopCustomizationResetSection =
  | 'cursor'
  | 'singularity'
  | 'general'
  | 'notifications'
  | 'all';

export interface CursorConfig {
  pack: CursorPackId;
  previewState: CursorStateId;
  previewBackground: CursorPreviewBg;
  previewZoomed: boolean;
  size: number;
  accentColor: string;
  transparency: number;
  glowIntensity: number;
  animationIntensity: number;
  reduceMotion: boolean;
  reduceTransparency: boolean;
  highVisibility: boolean;
}

export interface SingularityConfig {
  preset: SingularityPresetId;
  activityAwareness: boolean;
  previewActivityState: SingularityActivityState;
  desktopPosition: number;
  dragToMove: boolean;
  alwaysOnTop: boolean;
  showCompanion: boolean;
  size: number;
  accretionDiskIntensity: number;
  animationSpeed: number;
  glowIntensity: number;
  visualEffects: number;
  transparency: number;
  enableInteraction: boolean;
  cursorProximity: boolean;
  clickResponse: boolean;
  ecoMode: boolean;
  pauseAnimation: boolean;
}

export interface GeneralPreferencesConfig {
  displayName: string;
  workspaceLabel: string;
  showOrbitBar: boolean;
  focusWidget: boolean;
  musicWidget: boolean;
}

export interface NotificationsPreferencesConfig {
  unreadIndicator: boolean;
  upcomingEvents: boolean;
  dailyHabits: boolean;
}

export interface DesktopCustomizationSettings {
  cursor: CursorConfig;
  singularity: SingularityConfig;
  general: GeneralPreferencesConfig;
  notifications: NotificationsPreferencesConfig;
}

export interface DesktopCustomizationSettingsRecord extends DesktopCustomizationSettings {
  updatedAt: string;
  alwaysOnTopSupported: boolean;
}

export const DESKTOP_CUSTOMIZATION_LIMITS = {
  cursorSize: { min: 16, max: 48 },
  singularitySize: { min: 80, max: 280 },
  percent: { min: 0, max: 100 },
  desktopPosition: { min: 0, max: 8 },
  maxDisplayNameChars: 64,
} as const;

export interface CursorPackMeta {
  id: CursorPackId;
  label: string;
  description: string;
  defaultAccent: string;
  secondaryHex: string;
  bodyHex: string;
  rimHex: string;
  backdropStartHex: string;
  backdropEndHex: string;
  hasRing: boolean;
}

export const CURSOR_PACKS: readonly CursorPackMeta[] = [
  {
    id: 'orbital-glass',
    label: 'Orbital Glass',
    description: 'Crystalline glass pointer with tilted orbital ring.',
    defaultAccent: '#7597D8',
    secondaryHex: '#A5B4FC',
    bodyHex: '#E2EFFF',
    rimHex: '#38BDF8',
    backdropStartHex: '#0F1A33',
    backdropEndHex: '#182848',
    hasRing: true,
  },
  {
    id: 'singularity',
    label: 'Singularity',
    description: 'Dark obsidian pointer with photon rim.',
    defaultAccent: '#A78BFA',
    secondaryHex: '#38BDF8',
    bodyHex: '#1E2438',
    rimHex: '#C4B5FD',
    backdropStartHex: '#18102A',
    backdropEndHex: '#281642',
    hasRing: true,
  },
  {
    id: 'aurora',
    label: 'Aurora',
    description: 'Cyan-to-violet luminous pointer without ring.',
    defaultAccent: '#2DD4BF',
    secondaryHex: '#C084FC',
    bodyHex: '#E0F7F4',
    rimHex: '#67E8F9',
    backdropStartHex: '#0D262B',
    backdropEndHex: '#281B3D',
    hasRing: false,
  },
  {
    id: 'minimal-orbit',
    label: 'Minimal Orbit',
    description: 'Crisp high-contrast flat pointer for focus.',
    defaultAccent: '#E2E8F0',
    secondaryHex: '#94A3B8',
    bodyHex: '#F8FAFC',
    rimHex: '#0F172A',
    backdropStartHex: '#131C2B',
    backdropEndHex: '#1C2638',
    hasRing: false,
  },
];

export interface CursorStateMeta {
  id: CursorStateId;
  label: string;
  previewLabel: string;
}

export const CURSOR_STATES: readonly CursorStateMeta[] = [
  { id: 'default', label: 'Default', previewLabel: 'Default pointer' },
  { id: 'link', label: 'Link', previewLabel: 'Link select' },
  { id: 'text', label: 'Text', previewLabel: 'Text beam' },
  { id: 'busy', label: 'Busy', previewLabel: 'Busy spinner' },
  { id: 'working', label: 'Working', previewLabel: 'Working in background' },
  { id: 'precision', label: 'Precision', previewLabel: 'Precision crosshair' },
  { id: 'move', label: 'Move', previewLabel: 'Move' },
  { id: 'horizontal', label: 'Horizontal', previewLabel: 'Horizontal resize' },
  { id: 'vertical', label: 'Vertical', previewLabel: 'Vertical resize' },
  { id: 'diagonal', label: 'Diagonal', previewLabel: 'Diagonal resize' },
];

export interface CursorAccentSwatch {
  id: string;
  label: string;
  hex: string;
}

export const CURSOR_ACCENT_SWATCHES: readonly CursorAccentSwatch[] = [
  { id: 'periwinkle', label: 'Periwinkle', hex: '#7597D8' },
  { id: 'cyan', label: 'Cyan', hex: '#2DD4BF' },
  { id: 'sky', label: 'Sky Blue', hex: '#38BDF8' },
  { id: 'lavender', label: 'Lavender', hex: '#A78BFA' },
  { id: 'rose', label: 'Rose', hex: '#F472B6' },
  { id: 'amber', label: 'Peach', hex: '#FB923C' },
  { id: 'emerald', label: 'Emerald', hex: '#34D399' },
];

export interface SingularityPresetPalette {
  coreHex: string;
  ringHex: string;
  diskInnerHex: string;
  diskOuterHex: string;
  haloHex: string;
  particleHex: string;
}

export interface SingularityPresetMeta {
  id: Exclude<SingularityPresetId, 'custom'>;
  label: string;
  fullTitle: string;
  palette: SingularityPresetPalette;
  defaults: Pick<
    SingularityConfig,
    | 'size'
    | 'accretionDiskIntensity'
    | 'animationSpeed'
    | 'glowIntensity'
    | 'visualEffects'
    | 'transparency'
  >;
}

export const SINGULARITY_PRESETS: readonly SingularityPresetMeta[] = [
  {
    id: 'standard',
    label: 'Standard',
    fullTitle: 'Standard Singularity',
    palette: {
      coreHex: '#050811',
      ringHex: '#DCE9FF',
      diskInnerHex: '#93C5FD',
      diskOuterHex: '#4F6FB8',
      haloHex: '#7597D8',
      particleHex: '#BFDBFE',
    },
    defaults: {
      size: 160,
      accretionDiskIntensity: 75,
      animationSpeed: 50,
      glowIntensity: 60,
      visualEffects: 70,
      transparency: 10,
    },
  },
  {
    id: 'quiet',
    label: 'Quiet',
    fullTitle: 'Quiet Singularity',
    palette: {
      coreHex: '#080D18',
      ringHex: '#94A3B8',
      diskInnerHex: '#7597D8',
      diskOuterHex: '#334155',
      haloHex: '#64748B',
      particleHex: '#94A3B8',
    },
    defaults: {
      size: 136,
      accretionDiskIntensity: 40,
      animationSpeed: 22,
      glowIntensity: 30,
      visualEffects: 35,
      transparency: 24,
    },
  },
  {
    id: 'deep-space',
    label: 'Deep Space',
    fullTitle: 'Deep Space Singularity',
    palette: {
      coreHex: '#06030E',
      ringHex: '#E9D5FF',
      diskInnerHex: '#C084FC',
      diskOuterHex: '#6D28D9',
      haloHex: '#A855F7',
      particleHex: '#F0ABFC',
    },
    defaults: {
      size: 192,
      accretionDiskIntensity: 88,
      animationSpeed: 58,
      glowIntensity: 76,
      visualEffects: 82,
      transparency: 8,
    },
  },
  {
    id: 'aurora-core',
    label: 'Aurora Core',
    fullTitle: 'Aurora Core Singularity',
    palette: {
      coreHex: '#040D10',
      ringHex: '#CCFBF1',
      diskInnerHex: '#2DD4BF',
      diskOuterHex: '#0EA5E9',
      haloHex: '#34D399',
      particleHex: '#99F6E4',
    },
    defaults: {
      size: 176,
      accretionDiskIntensity: 82,
      animationSpeed: 46,
      glowIntensity: 68,
      visualEffects: 74,
      transparency: 12,
    },
  },
  {
    id: 'minimal-horizon',
    label: 'Minimal Horizon',
    fullTitle: 'Minimal Horizon',
    palette: {
      coreHex: '#0B1120',
      ringHex: '#CBD5E1',
      diskInnerHex: '#64748B',
      diskOuterHex: '#334155',
      haloHex: '#475569',
      particleHex: '#94A3B8',
    },
    defaults: {
      size: 128,
      accretionDiskIntensity: 28,
      animationSpeed: 18,
      glowIntensity: 20,
      visualEffects: 24,
      transparency: 18,
    },
  },
];

export interface SingularityActivityMeta {
  id: SingularityActivityState;
  label: string;
  tintHex: string;
}

export const SINGULARITY_ACTIVITY_STATES: readonly SingularityActivityMeta[] = [
  { id: 'idle', label: 'Idle', tintHex: '#7597D8' },
  { id: 'focus-active', label: 'Focus active', tintHex: '#A5B4FC' },
  { id: 'music-playing', label: 'Music playing', tintHex: '#38BDF8' },
  { id: 'task-completed', label: 'Task completed', tintHex: '#34D399' },
  { id: 'notification-available', label: 'Notification available', tintHex: '#FBBF24' },
];

export const SINGULARITY_POSITION_LABELS: readonly string[] = [
  'Top left',
  'Top center',
  'Top right',
  'Middle left',
  'Center',
  'Middle right',
  'Bottom left',
  'Bottom center',
  'Bottom right',
];

export function createDefaultCursorConfig(): CursorConfig {
  return {
    pack: 'orbital-glass',
    previewState: 'default',
    previewBackground: 'dark',
    previewZoomed: false,
    size: 32,
    accentColor: '#7597D8',
    transparency: 15,
    glowIntensity: 45,
    animationIntensity: 60,
    reduceMotion: false,
    reduceTransparency: false,
    highVisibility: false,
  };
}

export function createDefaultSingularityConfig(): SingularityConfig {
  return {
    preset: 'standard',
    activityAwareness: true,
    previewActivityState: 'idle',
    desktopPosition: 8,
    dragToMove: true,
    alwaysOnTop: false,
    showCompanion: false,
    size: 160,
    accretionDiskIntensity: 75,
    animationSpeed: 50,
    glowIntensity: 60,
    visualEffects: 70,
    transparency: 10,
    enableInteraction: true,
    cursorProximity: true,
    clickResponse: true,
    ecoMode: false,
    pauseAnimation: false,
  };
}

export function createDefaultGeneralPreferencesConfig(): GeneralPreferencesConfig {
  return {
    displayName: 'Nandi',
    workspaceLabel: 'Personal workspace',
    showOrbitBar: true,
    focusWidget: false,
    musicWidget: false,
  };
}

export function createDefaultNotificationsPreferencesConfig(): NotificationsPreferencesConfig {
  return {
    unreadIndicator: true,
    upcomingEvents: true,
    dailyHabits: true,
  };
}

export function createDefaultDesktopCustomizationSettings(): DesktopCustomizationSettings {
  return {
    cursor: createDefaultCursorConfig(),
    singularity: createDefaultSingularityConfig(),
    general: createDefaultGeneralPreferencesConfig(),
    notifications: createDefaultNotificationsPreferencesConfig(),
  };
}

export function cloneDesktopCustomizationSettings(
  settings: DesktopCustomizationSettings,
): DesktopCustomizationSettings {
  return {
    cursor: { ...settings.cursor },
    singularity: { ...settings.singularity },
    general: { ...settings.general },
    notifications: { ...settings.notifications },
  };
}

export function normalizeCustomizationHex(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase();
  }
  return null;
}

export function getCursorPackMeta(id: CursorPackId): CursorPackMeta {
  return CURSOR_PACKS.find((p) => p.id === id) ?? CURSOR_PACKS[0];
}

export function getCursorStateMeta(id: CursorStateId): CursorStateMeta {
  return CURSOR_STATES.find((s) => s.id === id) ?? CURSOR_STATES[0];
}

export function getSingularityPresetMeta(
  id: SingularityPresetId,
): SingularityPresetMeta {
  return (
    SINGULARITY_PRESETS.find((p) => p.id === id) ?? SINGULARITY_PRESETS[0]
  );
}

export function getSingularityActivityMeta(
  id: SingularityActivityState,
): SingularityActivityMeta {
  return (
    SINGULARITY_ACTIVITY_STATES.find((s) => s.id === id) ??
    SINGULARITY_ACTIVITY_STATES[0]
  );
}

export function applySingularityPreset(
  current: SingularityConfig,
  presetId: SingularityPresetId,
): SingularityConfig {
  if (presetId === 'custom') {
    return { ...current, preset: 'custom' };
  }
  const meta = getSingularityPresetMeta(presetId);
  return {
    ...current,
    preset: meta.id,
    ...meta.defaults,
  };
}
