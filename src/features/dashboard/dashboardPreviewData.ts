export type PreviewTaskPriority = 'high' | 'medium' | 'low';

export interface DashboardPreviewTask {
  id: string;
  title: string;
  priority: PreviewTaskPriority;
  time: string;
  defaultCompleted: boolean;
}

export interface DashboardPreviewDay {
  key: string;
  weekday: string;
  dayNumber: string;
  isDefaultSelected: boolean;
}

export type PreviewEventTone = 'accent' | 'secondary' | 'ready';

export interface DashboardPreviewEvent {
  id: string;
  time: string;
  title: string;
  category: string;
  tone: PreviewEventTone;
}

export interface DashboardPreviewNote {
  id: string;
  title: string;
  excerpt: string;
  updatedLabel: string;
}

export interface DashboardPreviewTrack {
  title: string;
  artist: string;
  elapsedLabel: string;
  durationLabel: string;
  progressPercent: number;
}

export interface DashboardPreviewSummary {
  tasksRemaining: number;
  tasksCompleted: number;
  tasksTotal: number;
  tasksPercent: number;
  focusTimeLabel: string;
  focusProgressPercent: number;
  focusTrend: readonly number[];
  habitsCompleted: number;
  habitsTotal: number;
  habitsPercent: number;
  upcomingEventsCount: number;
  nextEventTime: string;
  upcomingBars: readonly number[];
}

/**
 * Static presentational preview data aligned with
 * `design/reference/01-dashboard/dashboard.jpg`.
 *
 * Used only for preview/placeholder sections (Focus, Music, fallback labels);
 * Tasks, Notes, and Calendar panels derive from shared stores (SQLite on desktop).
 */
export const DASHBOARD_PREVIEW_SUMMARY: DashboardPreviewSummary = {
  tasksRemaining: 4,
  tasksCompleted: 2,
  tasksTotal: 6,
  tasksPercent: 33,
  focusTimeLabel: '2h 35m',
  focusProgressPercent: 64,
  focusTrend: [22, 34, 28, 52, 40, 74, 58, 92],
  habitsCompleted: 3,
  habitsTotal: 5,
  habitsPercent: 60,
  upcomingEventsCount: 9,
  nextEventTime: '13:00',
  upcomingBars: [30, 56, 40, 78, 94, 52],
};

export const DASHBOARD_PREVIEW_TASKS: readonly DashboardPreviewTask[] = [
  {
    id: 'preview-task-1',
    title: 'Complete UI Design Assignment',
    priority: 'high',
    time: '10:00',
    defaultCompleted: false,
  },
  {
    id: 'preview-task-2',
    title: 'Review Project Documentation',
    priority: 'medium',
    time: '11:30',
    defaultCompleted: false,
  },
  {
    id: 'preview-task-3',
    title: 'Prepare Weekly Meeting',
    priority: 'high',
    time: '14:00',
    defaultCompleted: false,
  },
  {
    id: 'preview-task-4',
    title: 'Update Development Progress',
    priority: 'low',
    time: '16:30',
    defaultCompleted: false,
  },
];

export const DASHBOARD_PREVIEW_MONTH_LABEL = 'December 2026';

export const DASHBOARD_PREVIEW_WEEK: readonly DashboardPreviewDay[] = [
  { key: '2026-12-21', weekday: 'Mon', dayNumber: '21', isDefaultSelected: false },
  { key: '2026-12-22', weekday: 'Tue', dayNumber: '22', isDefaultSelected: true },
  { key: '2026-12-23', weekday: 'Wed', dayNumber: '23', isDefaultSelected: false },
  { key: '2026-12-24', weekday: 'Thu', dayNumber: '24', isDefaultSelected: false },
  { key: '2026-12-25', weekday: 'Fri', dayNumber: '25', isDefaultSelected: false },
  { key: '2026-12-26', weekday: 'Sat', dayNumber: '26', isDefaultSelected: false },
  { key: '2026-12-27', weekday: 'Sun', dayNumber: '27', isDefaultSelected: false },
];

export const DASHBOARD_PREVIEW_EVENTS: readonly DashboardPreviewEvent[] = [
  {
    id: 'preview-event-1',
    time: '09:30',
    title: 'Project Development',
    category: 'Work',
    tone: 'accent',
  },
  {
    id: 'preview-event-2',
    time: '13:00',
    title: 'Team Discussion',
    category: 'Meeting',
    tone: 'secondary',
  },
  {
    id: 'preview-event-3',
    time: '15:30',
    title: 'Review Assignment',
    category: 'Personal',
    tone: 'ready',
  },
];

export const DASHBOARD_PREVIEW_NOTES: readonly DashboardPreviewNote[] = [
  {
    id: 'preview-note-1',
    title: 'Project ORBIT — Development Ideas',
    excerpt: 'ORBIT should feel like a quiet extension of the desktop. Keep the...',
    updatedLabel: '13 min ago',
  },
  {
    id: 'preview-note-2',
    title: 'Weekly Meeting Notes',
    excerpt: 'Review sprint progress and agree on deliverables for the next rel...',
    updatedLabel: '2h ago',
  },
];

export const DASHBOARD_PREVIEW_FOCUS = {
  durationLabel: '25:00',
  modeLabel: 'Focus',
  todayTotalLabel: '2h 35m',
  ringPercent: 100,
} as const;

export const DASHBOARD_PREVIEW_TRACK: DashboardPreviewTrack = {
  title: 'A Moment Apart',
  artist: 'ODESZA',
  elapsedLabel: '1:24',
  durationLabel: '3:54',
  progressPercent: 36,
};

export function getGreetingForHour(hour: number): string {
  if (hour >= 5 && hour < 12) return 'Good morning.';
  if (hour >= 12 && hour < 18) return 'Good afternoon.';
  return 'Good evening.';
}

export function formatDashboardDate(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatTwoDigitCount(value: number): string {
  const safe = Math.max(0, Math.floor(value));
  return safe < 10 ? `0${safe}` : String(safe);
}

export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}
