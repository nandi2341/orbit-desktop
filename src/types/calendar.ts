import type { EntityId, EntityTimestamps, IsoTimestamp } from './common.ts';
import type { TaskPriority, TaskStatus } from './tasks.ts';

export type RecurrenceFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type CalendarEventCategory =
  | 'work'
  | 'meeting'
  | 'personal'
  | 'study'
  | 'project'
  | 'other';

/**
 * Planned recurrence metadata aligned with docs/database-schema.md.
 * Exact SQLite storage encoding is deferred to Phase 5.
 */
export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  interval: number;
  until: IsoTimestamp | null;
  count: number | null;
}

export interface CalendarEvent extends EntityTimestamps {
  id: EntityId;
  title: string;
  description: string;
  startAt: IsoTimestamp;
  endAt: IsoTimestamp;
  allDay: boolean;
  location: string | null;
  label: string | null;
  category: CalendarEventCategory;
  recurrence: RecurrenceRule | null;
}

export interface CreateCalendarEventInput {
  title: string;
  description?: string;
  startAt: IsoTimestamp;
  endAt: IsoTimestamp;
  allDay?: boolean;
  location?: string | null;
  label?: string | null;
  category?: CalendarEventCategory;
  recurrence?: RecurrenceRule | null;
}

export interface UpdateCalendarEventInput {
  title?: string;
  description?: string;
  startAt?: IsoTimestamp;
  endAt?: IsoTimestamp;
  allDay?: boolean;
  location?: string | null;
  label?: string | null;
  category?: CalendarEventCategory;
  recurrence?: RecurrenceRule | null;
}

export interface CalendarEventFilter {
  from?: IsoTimestamp;
  to?: IsoTimestamp;
  search?: string;
}

/**
 * Read-only projection representing a Task deadline inside Calendar views.
 * Preserves the single-source-of-truth invariant: Calendar references Tasks
 * instead of duplicating Task records as CalendarEvent rows.
 */
export interface TaskDeadlineProjection {
  taskId: EntityId;
  title: string;
  dueAt: IsoTimestamp;
  status: TaskStatus;
  priority: TaskPriority;
}
