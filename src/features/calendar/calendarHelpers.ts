import { projectTaskDeadlines } from '../../services/projections.ts';
import type {
  CalendarEvent,
  CalendarEventCategory,
  EntityId,
  IsoTimestamp,
  RecurrenceFrequency,
  Task,
  TaskDeadlineProjection,
  TaskProject,
} from '../../types/index.ts';
import type { BadgeTone } from '../../components/ui/Badge.tsx';
import { getLocalDateKey, isSameLocalDay, startOfLocalDay } from '../tasks/tasksHelpers.ts';

export interface CalendarCategoryMeta {
  id: CalendarEventCategory;
  label: string;
  dotClass: string;
  barClass: string;
  pillClass: string;
  textClass: string;
  badgeTone: BadgeTone;
}

/**
 * Semantic category styles mapped strictly to CSS Custom Properties via Tailwind.
 * Zero hardcoded hex values — supports Dark and Light themes cleanly.
 */
export const CALENDAR_CATEGORIES: readonly CalendarCategoryMeta[] = [
  {
    id: 'work',
    label: 'Work',
    dotClass: 'bg-accent',
    barClass: 'bg-accent',
    pillClass: 'bg-accent-soft text-accent border-accent-border',
    textClass: 'text-accent',
    badgeTone: 'accent',
  },
  {
    id: 'meeting',
    label: 'Meeting',
    dotClass: 'bg-accent-secondary',
    barClass: 'bg-accent-secondary',
    pillClass: 'bg-accent-secondary-soft text-accent-secondary border-accent-secondary-border',
    textClass: 'text-accent-secondary',
    badgeTone: 'secondary',
  },
  {
    id: 'personal',
    label: 'Personal',
    dotClass: 'bg-ready',
    barClass: 'bg-ready',
    pillClass: 'bg-ready-soft text-ready border-ready-border',
    textClass: 'text-ready',
    badgeTone: 'ready',
  },
  {
    id: 'study',
    label: 'Study',
    dotClass: 'bg-warning',
    barClass: 'bg-warning',
    pillClass: 'bg-warning-soft text-warning border-warning-border',
    textClass: 'text-warning',
    badgeTone: 'warning',
  },
  {
    id: 'project',
    label: 'Project',
    dotClass: 'bg-info',
    barClass: 'bg-info',
    pillClass: 'bg-info-soft text-info border-info-border',
    textClass: 'text-info',
    badgeTone: 'accent',
  },
  {
    id: 'other',
    label: 'Other',
    dotClass: 'bg-danger',
    barClass: 'bg-danger',
    pillClass: 'bg-danger-soft text-danger border-danger-border',
    textClass: 'text-danger',
    badgeTone: 'danger',
  },
];

const CATEGORY_META_MAP = new Map<CalendarEventCategory, CalendarCategoryMeta>(
  CALENDAR_CATEGORIES.map((meta) => [meta.id, meta]),
);

export function getCalendarCategoryMeta(category: CalendarEventCategory): CalendarCategoryMeta {
  return CATEGORY_META_MAP.get(category) ?? CALENDAR_CATEGORIES[0];
}

export const MONDAY_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

export interface CalendarDayCell {
  date: Date;
  key: string;
  inCurrentMonth: boolean;
}

export function parseLocalDateKey(dateKey: string): Date {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export { getLocalDateKey, isSameLocalDay };

export function formatCalendarMonthYear(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(date);
}

export function formatSelectedDayHeading(dateKey: string): string {
  const date = parseLocalDateKey(dateKey);
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(date);
}

export function formatFullDateLabel(date: Date): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function formatTimeHHMM(iso: IsoTimestamp): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatEventTimeRange(event: Pick<CalendarEvent, 'startAt' | 'endAt' | 'allDay'>): string {
  if (event.allDay) return 'All day';
  return `${formatTimeHHMM(event.startAt)} – ${formatTimeHHMM(event.endAt)}`;
}

export function buildLocalIsoFromParts(dateStr: string, timeStr: string): IsoTimestamp | null {
  const cleanDate = dateStr.trim();
  const dateMatch = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dateMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]) - 1;
  const day = Number(dateMatch[3]);

  const timeMatch = timeStr.trim().match(/^(\d{2}):(\d{2})$/);
  if (!timeMatch) return null;

  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;

  const parsed = new Date(year, month, day, hour, minute, 0, 0);
  if (Number.isNaN(parsed.getTime())) return null;
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month ||
    parsed.getDate() !== day
  ) {
    return null;
  }
  return parsed.toISOString();
}

/**
 * Monday-first month grid matching `design/reference/05-calendar/calendar_1.jpg`.
 * Produces 35 cells when the month fits in 5 rows, or 42 cells when 6 rows are needed.
 */
export function buildMondayMonthGrid(year: number, monthIndex: number): CalendarDayCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7; // Mon=0 ... Sun=6
  const lastOfMonth = new Date(year, monthIndex + 1, 0);
  const daysInMonth = lastOfMonth.getDate();
  const totalSlots = mondayOffset + daysInMonth;
  const cellCount = totalSlots > 35 ? 42 : 35;

  const gridStart = new Date(year, monthIndex, 1 - mondayOffset);
  const cells: CalendarDayCell[] = [];
  for (let i = 0; i < cellCount; i += 1) {
    const cellDate = new Date(gridStart);
    cellDate.setDate(gridStart.getDate() + i);
    cells.push({
      date: cellDate,
      key: getLocalDateKey(cellDate),
      inCurrentMonth: cellDate.getMonth() === monthIndex,
    });
  }
  return cells;
}

/**
 * Monday–Sunday 7-day strip containing `dateKey`.
 */
export function buildMondayWeekDays(dateKey: string): CalendarDayCell[] {
  const anchor = parseLocalDateKey(dateKey);
  const mondayOffset = (anchor.getDay() + 6) % 7;
  const monday = new Date(anchor);
  monday.setDate(anchor.getDate() - mondayOffset);

  const days: CalendarDayCell[] = [];
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    days.push({
      date: d,
      key: getLocalDateKey(d),
      inCurrentMonth: d.getMonth() === anchor.getMonth(),
    });
  }
  return days;
}

export function eventOccursOnDateKey(event: CalendarEvent, dateKey: string): boolean {
  const dayStart = parseLocalDateKey(dateKey);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = parseLocalDateKey(dateKey);
  dayEnd.setHours(23, 59, 59, 999);

  const startMs = Date.parse(event.startAt);
  const endMs = Date.parse(event.endAt);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return false;

  return startMs <= dayEnd.getTime() && endMs >= dayStart.getTime();
}

export interface CalendarEventFilterOptions {
  selectedCategory: CalendarEventCategory | 'all';
  searchQuery: string;
}

export function filterCalendarEvents(
  events: readonly CalendarEvent[],
  options: CalendarEventFilterOptions,
): CalendarEvent[] {
  const search = options.searchQuery.trim().toLowerCase();

  return events
    .filter((event) => {
      if (options.selectedCategory !== 'all' && event.category !== options.selectedCategory) {
        return false;
      }
      if (search) {
        const haystack = [
          event.title,
          event.description,
          event.location ?? '',
          event.label ?? '',
          event.category,
        ]
          .join('\n')
          .toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const startDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
      if (startDiff !== 0) return startDiff;
      return a.id.localeCompare(b.id);
    });
}

export interface CalendarTaskDeadlineItem extends TaskDeadlineProjection {
  projectName: string | null;
  dateKey: string;
  timeLabel: string;
  isOverdue: boolean;
}

export interface ProjectTaskDeadlinesOptions {
  showCompleted?: boolean;
  searchQuery?: string;
  nowMs?: number;
}

/**
 * Derives read-only Calendar deadline items from canonical `useTasksStore` records.
 * Reuses `projectTaskDeadlines` — zero task records are duplicated.
 */
export function deriveCalendarTaskDeadlines(
  tasks: readonly Task[],
  projects: readonly TaskProject[],
  options: ProjectTaskDeadlinesOptions = {},
): CalendarTaskDeadlineItem[] {
  const showCompleted = options.showCompleted ?? true;
  const search = options.searchQuery?.trim().toLowerCase() ?? '';
  const nowMs = options.nowMs ?? Date.now();

  const projectNameById = new Map<EntityId, string>(projects.map((p) => [p.id, p.name]));
  const taskProjectById = new Map<EntityId, EntityId | null>(
    tasks.map((t) => [t.id, t.projectId]),
  );

  return projectTaskDeadlines(tasks)
    .filter((item) => {
      if (!showCompleted && item.status === 'done') return false;
      if (search) {
        const projId = taskProjectById.get(item.taskId) ?? null;
        const projName = projId ? (projectNameById.get(projId) ?? '') : '';
        if (!`${item.title}\n${projName}`.toLowerCase().includes(search)) {
          return false;
        }
      }
      return true;
    })
    .map((item) => {
      const dueDate = new Date(item.dueAt);
      const projId = taskProjectById.get(item.taskId) ?? null;
      return {
        ...item,
        projectName: projId ? (projectNameById.get(projId) ?? null) : null,
        dateKey: getLocalDateKey(dueDate),
        timeLabel: formatTimeHHMM(item.dueAt),
        isOverdue: item.status !== 'done' && Date.parse(item.dueAt) < nowMs,
      };
    });
}

export interface CalendarEventDraft {
  title: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  allDay: boolean;
  recurrenceFrequency: RecurrenceFrequency | 'none';
  recurrenceInterval: string;
}

export interface CalendarEventValidationResult {
  valid: boolean;
  fieldErrors: Partial<Record<'title' | 'startDate' | 'endDate' | 'recurrenceInterval', string>>;
  startAt: IsoTimestamp | null;
  endAt: IsoTimestamp | null;
}

export function validateCalendarEventDraft(
  draft: CalendarEventDraft,
): CalendarEventValidationResult {
  const fieldErrors: CalendarEventValidationResult['fieldErrors'] = {};

  if (draft.title.trim().length === 0) {
    fieldErrors.title = 'Event title is required.';
  }

  const startAt = draft.allDay
    ? buildLocalIsoFromParts(draft.startDate, '00:00')
    : buildLocalIsoFromParts(draft.startDate, draft.startTime);

  const endAt = draft.allDay
    ? buildLocalIsoFromParts(draft.endDate || draft.startDate, '23:59')
    : buildLocalIsoFromParts(draft.endDate || draft.startDate, draft.endTime);

  if (!startAt) {
    fieldErrors.startDate = 'Please enter a valid start date and time.';
  }

  if (!endAt) {
    fieldErrors.endDate = 'Please enter a valid end date and time.';
  } else if (startAt && Date.parse(endAt) < Date.parse(startAt)) {
    fieldErrors.endDate = 'End date/time must be after start date/time.';
  }

  if (draft.recurrenceFrequency !== 'none') {
    const parsedInterval = Number(draft.recurrenceInterval);
    if (!Number.isInteger(parsedInterval) || parsedInterval < 1) {
      fieldErrors.recurrenceInterval = 'Repeat interval must be a whole number >= 1.';
    }
  }

  return {
    valid: Object.keys(fieldErrors).length === 0,
    fieldErrors,
    startAt,
    endAt,
  };
}

/**
 * Combined schedule entry used by Dashboard Upcoming Events and Agenda views.
 * Preserves origin identity (`kind: 'event' | 'task_deadline'`).
 */
export type CombinedScheduleItem =
  | {
      kind: 'event';
      key: string;
      eventId: EntityId;
      dateKey: string;
      timestampMs: number;
      timeLabel: string;
      title: string;
      category: CalendarEventCategory;
      allDay: boolean;
    }
  | {
      kind: 'task_deadline';
      key: string;
      taskId: EntityId;
      dateKey: string;
      timestampMs: number;
      timeLabel: string;
      title: string;
      status: Task['status'];
      priority: Task['priority'];
      isOverdue: boolean;
    };

export function buildCombinedScheduleForDay(
  events: readonly CalendarEvent[],
  tasks: readonly Task[],
  dateKey: string,
  nowMs: number = Date.now(),
): CombinedScheduleItem[] {
  const items: CombinedScheduleItem[] = [];

  for (const event of events) {
    if (!eventOccursOnDateKey(event, dateKey)) continue;
    items.push({
      kind: 'event',
      key: `event:${event.id}`,
      eventId: event.id,
      dateKey,
      timestampMs: Date.parse(event.startAt),
      timeLabel: event.allDay ? 'All day' : formatTimeHHMM(event.startAt),
      title: event.title,
      category: event.category,
      allDay: event.allDay,
    });
  }

  for (const deadline of projectTaskDeadlines(tasks)) {
    const dueDate = new Date(deadline.dueAt);
    if (getLocalDateKey(dueDate) !== dateKey) continue;
    items.push({
      kind: 'task_deadline',
      key: `task:${deadline.taskId}`,
      taskId: deadline.taskId,
      dateKey,
      timestampMs: dueDate.getTime(),
      timeLabel: formatTimeHHMM(deadline.dueAt),
      title: deadline.title,
      status: deadline.status,
      priority: deadline.priority,
      isOverdue: deadline.status !== 'done' && dueDate.getTime() < nowMs,
    });
  }

  return items.sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
    if (a.kind !== b.kind) return a.kind === 'event' ? -1 : 1;
    return a.title.localeCompare(b.title);
  });
}

export interface DashboardUpcomingSummary {
  totalUpcomingCount: number;
  eventCount: number;
  taskDeadlineCount: number;
  nextTimeLabel: string;
  dailyBars: number[];
}

/**
 * Derives Dashboard "Upcoming Events" summary card metrics from the live
 * Calendar events store and canonical Tasks deadlines (no duplicated state).
 */
export function computeDashboardUpcomingSummary(
  events: readonly CalendarEvent[],
  tasks: readonly Task[],
  nowMs: number = Date.now(),
  windowDays = 6,
): DashboardUpcomingSummary {
  const startToday = startOfLocalDay(nowMs);
  const windowEnd = new Date(startToday);
  windowEnd.setDate(startToday.getDate() + windowDays);

  const upcomingEvents = events.filter((event) => {
    const endMs = Date.parse(event.endAt);
    return !Number.isNaN(endMs) && endMs >= nowMs && Date.parse(event.startAt) < windowEnd.getTime();
  });

  const upcomingTaskDeadlines = projectTaskDeadlines(tasks).filter((deadline) => {
    if (deadline.status === 'done') return false;
    const dueMs = Date.parse(deadline.dueAt);
    return !Number.isNaN(dueMs) && dueMs >= nowMs && dueMs < windowEnd.getTime();
  });

  const allTimestamps = [
    ...upcomingEvents.map((e) => ({ ms: Date.parse(e.startAt), allDay: e.allDay })),
    ...upcomingTaskDeadlines.map((d) => ({ ms: Date.parse(d.dueAt), allDay: false })),
  ].sort((a, b) => a.ms - b.ms);

  let nextTimeLabel = 'None';
  if (allTimestamps.length > 0) {
    const first = allTimestamps[0];
    if (first.allDay) {
      nextTimeLabel = 'All day';
    } else {
      const nextDate = new Date(first.ms);
      nextTimeLabel = isSameLocalDay(nextDate, new Date(nowMs))
        ? formatTimeHHMM(nextDate.toISOString())
        : nextDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
  }

  const counts: number[] = [];
  for (let i = 0; i < windowDays; i += 1) {
    const day = new Date(startToday);
    day.setDate(startToday.getDate() + i);
    const key = getLocalDateKey(day);

    const eventDayCount = events.filter((e) => eventOccursOnDateKey(e, key)).length;
    const taskDayCount = projectTaskDeadlines(tasks).filter(
      (d) => d.status !== 'done' && getLocalDateKey(new Date(d.dueAt)) === key,
    ).length;
    counts.push(eventDayCount + taskDayCount);
  }

  const maxCount = Math.max(...counts, 1);
  const dailyBars = counts.map((count) =>
    count === 0 ? 14 : Math.max(24, Math.round((count / maxCount) * 100)),
  );

  return {
    totalUpcomingCount: upcomingEvents.length + upcomingTaskDeadlines.length,
    eventCount: upcomingEvents.length,
    taskDeadlineCount: upcomingTaskDeadlines.length,
    nextTimeLabel,
    dailyBars,
  };
}

export interface CalendarModalSaveOutcome {
  shouldClose: boolean;
  errorMessage: string | null;
}

export async function runCalendarEventSave(
  action: () => Promise<boolean>,
  getLatestError?: () => string | null,
): Promise<CalendarModalSaveOutcome> {
  try {
    const succeeded = await action();
    if (succeeded) {
      return { shouldClose: true, errorMessage: null };
    }
    const latestError = getLatestError?.() ?? null;
    return {
      shouldClose: false,
      errorMessage: latestError?.trim() || 'Could not save event. Please try again.',
    };
  } catch (err) {
    const message = err instanceof Error && err.message.trim().length > 0 ? err.message : null;
    return {
      shouldClose: false,
      errorMessage: message ?? 'Could not save event. Please try again.',
    };
  }
}
