import type { EntityId, EntityTimestamps, IsoTimestamp } from './common.ts';
import type { ThemeMode } from './theme.ts';

/**
 * Canonical types for planned modules (Phase 6+) and baseline settings.
 * These are structural contracts only; no runtime UI or persistence exists yet.
 */

export type FocusSessionStatus = 'completed' | 'cancelled';

export interface FocusSession extends EntityTimestamps {
  id: EntityId;
  label: string;
  durationMinutes: number;
  startedAt: IsoTimestamp;
  endedAt: IsoTimestamp | null;
  status: FocusSessionStatus;
  linkedTaskId: EntityId | null;
}

export type HabitFrequency = 'daily' | 'weekly';

export interface Habit extends EntityTimestamps {
  id: EntityId;
  name: string;
  description: string;
  frequency: HabitFrequency;
  targetPerPeriod: number;
  archived: boolean;
}

export interface HabitLog extends EntityTimestamps {
  id: EntityId;
  habitId: EntityId;
  dateKey: string;
  completedCount: number;
}

export interface AppSettings {
  themeMode: ThemeMode;
  activeThemeId: string;
  sidebarCollapsed: boolean;
  reducedMotionOverride: boolean | null;
  updatedAt: IsoTimestamp;
}

export interface UpdateAppSettingsInput {
  themeMode?: ThemeMode;
  activeThemeId?: string;
  sidebarCollapsed?: boolean;
  reducedMotionOverride?: boolean | null;
}

export interface WidgetSetting extends EntityTimestamps {
  id: EntityId;
  widgetKey: string;
  enabled: boolean;
  positionX: number | null;
  positionY: number | null;
}
