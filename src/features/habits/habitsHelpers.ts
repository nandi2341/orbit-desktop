import {
  BookOpen,
  Droplets,
  Dumbbell,
  FileText,
  GraduationCap,
  Monitor,
  Palette,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import type {
  HabitColorToken,
  HabitIconKey,
  HabitsFilterTab,
  HabitWithStatus,
} from '../../types/index.ts';

export interface HabitColorMeta {
  token: HabitColorToken;
  label: string;
  badgeClass: string;
  doneButtonClass: string;
  filledCircleClass: string;
  todayRingClass: string;
  swatchClass: string;
}

/**
 * Maps habit color tokens strictly to ORBIT semantic CSS-token Tailwind utilities.
 * Zero hardcoded hex colors, compatible with both Dark and Light themes.
 */
export const HABIT_COLOR_META: Record<HabitColorToken, HabitColorMeta> = {
  blue: {
    token: 'blue',
    label: 'Blue',
    badgeClass: 'border-accent-border bg-accent-soft text-accent',
    doneButtonClass: 'border-accent-border bg-accent-soft text-accent',
    filledCircleClass: 'border-accent bg-accent text-text-on-accent',
    todayRingClass: 'border-accent text-accent',
    swatchClass: 'bg-accent',
  },
  purple: {
    token: 'purple',
    label: 'Purple',
    badgeClass: 'border-accent-secondary-border bg-accent-secondary-soft text-accent-secondary',
    doneButtonClass: 'border-accent-secondary-border bg-accent-secondary-soft text-accent-secondary',
    filledCircleClass: 'border-accent-secondary bg-accent-secondary text-text-on-accent',
    todayRingClass: 'border-accent-secondary text-accent-secondary',
    swatchClass: 'bg-accent-secondary',
  },
  green: {
    token: 'green',
    label: 'Green',
    badgeClass: 'border-ready-border bg-ready-soft text-ready',
    doneButtonClass: 'border-ready-border bg-ready-soft text-ready',
    filledCircleClass: 'border-ready bg-ready text-text-on-accent',
    todayRingClass: 'border-ready text-ready',
    swatchClass: 'bg-ready',
  },
  amber: {
    token: 'amber',
    label: 'Amber',
    badgeClass: 'border-warning-border bg-warning-soft text-warning',
    doneButtonClass: 'border-warning-border bg-warning-soft text-warning',
    filledCircleClass: 'border-warning bg-warning text-text-on-accent',
    todayRingClass: 'border-warning text-warning',
    swatchClass: 'bg-warning',
  },
  rose: {
    token: 'rose',
    label: 'Rose',
    badgeClass: 'border-danger-border bg-danger-soft text-danger',
    doneButtonClass: 'border-danger-border bg-danger-soft text-danger',
    filledCircleClass: 'border-danger bg-danger text-text-on-accent',
    todayRingClass: 'border-danger text-danger',
    swatchClass: 'bg-danger',
  },
  cyan: {
    token: 'cyan',
    label: 'Cyan',
    badgeClass: 'border-info-border bg-info-soft text-info',
    doneButtonClass: 'border-info-border bg-info-soft text-info',
    filledCircleClass: 'border-info bg-info text-text-on-accent',
    todayRingClass: 'border-info text-info',
    swatchClass: 'bg-info',
  },
};

export interface HabitIconMeta {
  key: HabitIconKey;
  label: string;
  Icon: LucideIcon;
}

export const HABIT_ICON_OPTIONS: readonly HabitIconMeta[] = [
  { key: 'book-open', label: 'Reading', Icon: BookOpen },
  { key: 'graduation-cap', label: 'Study', Icon: GraduationCap },
  { key: 'file-text', label: 'Notes', Icon: FileText },
  { key: 'monitor', label: 'Workspace', Icon: Monitor },
  { key: 'palette', label: 'Creative', Icon: Palette },
  { key: 'dumbbell', label: 'Exercise', Icon: Dumbbell },
  { key: 'droplets', label: 'Hydration', Icon: Droplets },
  { key: 'sparkles', label: 'Mindfulness', Icon: Sparkles },
];

const ICON_MAP = new Map<string, LucideIcon>(
  HABIT_ICON_OPTIONS.map((entry) => [entry.key, entry.Icon]),
);

export function getHabitIconComponent(iconKey: string): LucideIcon {
  return ICON_MAP.get(iconKey) ?? BookOpen;
}

export const WEEKDAY_OPTIONS = [
  { id: 1, short: 'Mon' },
  { id: 2, short: 'Tue' },
  { id: 3, short: 'Wed' },
  { id: 4, short: 'Thu' },
  { id: 5, short: 'Fri' },
  { id: 6, short: 'Sat' },
  { id: 7, short: 'Sun' },
] as const;

const WEEKDAY_SHORT_MAP = new Map<number, string>(
  WEEKDAY_OPTIONS.map((w) => [w.id, w.short]),
);

export function formatScheduleLabel(scheduleDays: readonly number[]): string {
  const uniqueSorted = Array.from(new Set(scheduleDays)).sort((a, b) => a - b);
  if (uniqueSorted.length === 7) return 'Every day';
  if (
    uniqueSorted.length === 5 &&
    uniqueSorted[0] === 1 &&
    uniqueSorted[4] === 5
  ) {
    return 'Weekdays';
  }
  if (
    uniqueSorted.length === 2 &&
    uniqueSorted[0] === 6 &&
    uniqueSorted[1] === 7
  ) {
    return 'Weekends';
  }
  return uniqueSorted
    .map((day) => WEEKDAY_SHORT_MAP.get(day) ?? '')
    .filter(Boolean)
    .join(', ');
}

export function formatStreakLabel(streak: number): string {
  const safe = Math.max(0, Math.floor(streak));
  return safe === 1 ? '1 day' : `${safe} days`;
}

export function filterHabitsByTab(
  items: readonly HabitWithStatus[],
  tab: HabitsFilterTab,
): HabitWithStatus[] {
  switch (tab) {
    case 'today':
      return items.filter((item) => item.isScheduledToday);
    case 'remaining':
      return items.filter((item) => item.isScheduledToday && !item.completedToday);
    case 'completed':
      return items.filter((item) => item.isScheduledToday && item.completedToday);
    case 'all':
    default:
      return [...items];
  }
}

export const HABITS_FILTER_TABS: readonly { id: HabitsFilterTab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'remaining', label: 'Remaining' },
  { id: 'completed', label: 'Completed' },
  { id: 'all', label: 'All habits' },
];
