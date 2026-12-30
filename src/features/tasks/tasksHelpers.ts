import type { TasksSortOrder, TasksTab } from '../../stores/tasksStore.ts';
import type {
  EntityId,
  IsoTimestamp,
  Task,
  TaskAccentTone,
  TaskPriority,
  TaskProject,
  TaskStatus,
} from '../../types/index.ts';

export interface ProjectToneStyle {
  dot: string;
  text: string;
}

/**
 * Maps semantic tone identifiers to CSS-token-backed Tailwind utility classes.
 * Zero hardcoded hex colors — works across both Dark and Light themes.
 */
export const PROJECT_TONE_STYLES: Record<TaskAccentTone, ProjectToneStyle> = {
  accent: { dot: 'bg-accent', text: 'text-accent' },
  secondary: { dot: 'bg-accent-secondary', text: 'text-accent-secondary' },
  ready: { dot: 'bg-ready', text: 'text-ready' },
  warning: { dot: 'bg-warning', text: 'text-warning' },
};

export function getProjectToneStyle(tone: TaskAccentTone | undefined): ProjectToneStyle {
  return PROJECT_TONE_STYLES[tone ?? 'accent'];
}

export interface PriorityMeta {
  label: string;
  rank: number;
  badgeClass: string;
}

export const PRIORITY_META: Record<TaskPriority, PriorityMeta> = {
  high: {
    label: 'High',
    rank: 3,
    badgeClass: 'bg-danger-soft border-danger-border text-danger',
  },
  medium: {
    label: 'Medium',
    rank: 2,
    badgeClass: 'bg-warning-soft border-warning-border text-warning',
  },
  low: {
    label: 'Low',
    rank: 1,
    badgeClass: 'bg-ready-soft border-ready-border text-ready',
  },
};

export interface StatusMeta {
  label: string;
  textClass: string;
  dotClass: string;
}

export const STATUS_META: Record<TaskStatus, StatusMeta> = {
  todo: {
    label: 'To Do',
    textClass: 'text-text-secondary',
    dotClass: 'bg-text-muted',
  },
  in_progress: {
    label: 'In Progress',
    textClass: 'text-accent',
    dotClass: 'bg-accent',
  },
  done: {
    label: 'Completed',
    textClass: 'text-ready',
    dotClass: 'bg-ready',
  },
};

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function startOfLocalDay(ms: number): Date {
  const date = new Date(ms);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function isTaskDueToday(task: Task, nowMs: number = Date.now()): boolean {
  if (!task.dueAt) return false;
  const due = new Date(task.dueAt);
  if (Number.isNaN(due.getTime())) return false;
  return isSameLocalDay(due, new Date(nowMs));
}

export function isTaskOverdue(task: Task, nowMs: number = Date.now()): boolean {
  if (task.status === 'done' || !task.dueAt) return false;
  const dueMs = Date.parse(task.dueAt);
  if (Number.isNaN(dueMs)) return false;
  return dueMs < nowMs;
}

export function isTaskUpcoming(task: Task, nowMs: number = Date.now()): boolean {
  if (task.status === 'done' || !task.dueAt) return false;
  const due = new Date(task.dueAt);
  if (Number.isNaN(due.getTime())) return false;
  const tomorrow = startOfLocalDay(nowMs);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return due.getTime() >= tomorrow.getTime();
}

export interface TaskSummaryStats {
  todayTotal: number;
  todayCompleted: number;
  todayRemaining: number;
  overdueCount: number;
  completionPercent: number;
}

export function computeTaskSummary(
  tasks: readonly Task[],
  nowMs: number = Date.now(),
): TaskSummaryStats {
  const todayTasks = tasks.filter((task) => isTaskDueToday(task, nowMs));
  const todayTotal = todayTasks.length;
  const todayCompleted = todayTasks.filter((task) => task.status === 'done').length;
  const todayRemaining = Math.max(0, todayTotal - todayCompleted);
  const overdueCount = tasks.filter((task) => isTaskOverdue(task, nowMs)).length;
  const completionPercent =
    todayTotal === 0 ? 0 : Math.round((todayCompleted / todayTotal) * 100);

  return {
    todayTotal,
    todayCompleted,
    todayRemaining,
    overdueCount,
    completionPercent,
  };
}

export interface FilterTasksOptions {
  activeTab: TasksTab;
  selectedProjectId: EntityId | null;
  filterPriority: TaskPriority | 'all';
  filterStatus: TaskStatus | 'all';
  searchQuery: string;
  sortBy: TasksSortOrder;
  projects: readonly TaskProject[];
  nowMs?: number;
}

export function filterAndSortTasks(
  tasks: readonly Task[],
  options: FilterTasksOptions,
): Task[] {
  const nowMs = options.nowMs ?? Date.now();
  const search = options.searchQuery.trim().toLowerCase();
  const projectNameById = new Map(options.projects.map((p) => [p.id, p.name]));

  const filtered = tasks.filter((task) => {
    switch (options.activeTab) {
      case 'today':
        if (!isTaskDueToday(task, nowMs)) return false;
        break;
      case 'upcoming':
        if (!isTaskUpcoming(task, nowMs)) return false;
        break;
      case 'overdue':
        if (!isTaskOverdue(task, nowMs)) return false;
        break;
      case 'completed':
        if (task.status !== 'done') return false;
        break;
      default:
        break;
    }

    if (options.selectedProjectId !== null && task.projectId !== options.selectedProjectId) {
      return false;
    }

    if (options.filterPriority !== 'all' && task.priority !== options.filterPriority) {
      return false;
    }

    if (options.filterStatus !== 'all' && task.status !== options.filterStatus) {
      return false;
    }

    if (search) {
      const projectName = task.projectId ? (projectNameById.get(task.projectId) ?? '') : '';
      const subtaskText = task.subtasks.map((s) => s.title).join(' ');
      const haystack = `${task.title}\n${task.description}\n${projectName}\n${subtaskText}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    if (options.sortBy === 'priority') {
      const diff = PRIORITY_META[b.priority].rank - PRIORITY_META[a.priority].rank;
      if (diff !== 0) return diff;
    } else if (options.sortBy === 'title') {
      const diff = a.title.localeCompare(b.title);
      if (diff !== 0) return diff;
    } else if (options.sortBy === 'due_date') {
      const aTime = a.dueAt ? Date.parse(a.dueAt) : Number.POSITIVE_INFINITY;
      const bTime = b.dueAt ? Date.parse(b.dueAt) : Number.POSITIVE_INFINITY;
      if (aTime !== bTime) return aTime - bTime;
    }

    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.id.localeCompare(b.id);
  });

  return filtered;
}

export function formatTaskDueLabel(dueAt: IsoTimestamp | null, nowMs: number = Date.now()): string {
  if (!dueAt) return 'No date';
  const due = new Date(dueAt);
  if (Number.isNaN(due.getTime())) return 'Invalid';

  const now = new Date(nowMs);
  if (isSameLocalDay(due, now)) {
    const hours = String(due.getHours()).padStart(2, '0');
    const minutes = String(due.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  return due.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function countCompletedSubtasks(task: Task): { done: number; total: number } {
  const total = task.subtasks.length;
  const done = task.subtasks.filter((sub) => sub.completed).length;
  return { done, total };
}

export function toLocalDateTimeParts(iso: IsoTimestamp | null): { date: string; time: string } {
  if (!iso) return { date: '', time: '' };
  const dateObj = new Date(iso);
  if (Number.isNaN(dateObj.getTime())) return { date: '', time: '' };

  const yyyy = dateObj.getFullYear();
  const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
  const dd = String(dateObj.getDate()).padStart(2, '0');
  const hh = String(dateObj.getHours()).padStart(2, '0');
  const min = String(dateObj.getMinutes()).padStart(2, '0');
  return { date: `${yyyy}-${mm}-${dd}`, time: `${hh}:${min}` };
}

export function fromLocalDateTimeParts(dateStr: string, timeStr: string): IsoTimestamp | null {
  const cleanDate = dateStr.trim();
  if (!cleanDate) return null;
  const match = cleanDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);

  let hour = 17;
  let minute = 0;
  const timeMatch = timeStr.trim().match(/^(\d{2}):(\d{2})$/);
  if (timeMatch) {
    hour = Number(timeMatch[1]);
    minute = Number(timeMatch[2]);
  }

  const parsed = new Date(year, month, day, hour, minute, 0, 0);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function getLocalDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export interface CalendarCell {
  date: Date;
  key: string;
  inCurrentMonth: boolean;
}

export function buildCalendarMonthGrid(year: number, monthIndex: number): CalendarCell[] {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const startDayOfWeek = firstOfMonth.getDay(); // 0 = Sunday
  const gridStart = new Date(year, monthIndex, 1 - startDayOfWeek);

  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i += 1) {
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

export function reorderListByIds(
  currentIds: readonly EntityId[],
  sourceId: EntityId,
  targetId: EntityId,
): EntityId[] {
  if (sourceId === targetId) return [...currentIds];
  const fromIndex = currentIds.indexOf(sourceId);
  const toIndex = currentIds.indexOf(targetId);
  if (fromIndex === -1 || toIndex === -1) return [...currentIds];

  const next = [...currentIds];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export interface TaskModalSaveOutcome {
  shouldClose: boolean;
  errorMessage: string | null;
}

export async function runTaskEditorSave(
  action: () => Promise<boolean>,
  getLatestError?: () => string | null,
): Promise<TaskModalSaveOutcome> {
  try {
    const succeeded = await action();
    if (succeeded) {
      return { shouldClose: true, errorMessage: null };
    }
    const latestError = getLatestError?.() ?? null;
    return {
      shouldClose: false,
      errorMessage: latestError?.trim() || 'Could not save task. Please try again.',
    };
  } catch (err) {
    const message = err instanceof Error && err.message.trim().length > 0 ? err.message : null;
    return {
      shouldClose: false,
      errorMessage: message ?? 'Could not save task. Please try again.',
    };
  }
}
