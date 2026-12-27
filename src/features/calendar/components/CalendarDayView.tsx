import { Check, Folder, MapPin, Plus, Repeat } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import type { CalendarEvent } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  eventOccursOnDateKey,
  formatEventTimeRange,
  formatSelectedDayHeading,
  getCalendarCategoryMeta,
  type CalendarTaskDeadlineItem,
} from '../calendarHelpers.ts';

interface CalendarDayViewProps {
  cursorDateKey: string;
  events: readonly CalendarEvent[];
  deadlines: readonly CalendarTaskDeadlineItem[];
  showTaskDeadlines: boolean;
  onSelectEvent: (event: CalendarEvent) => void;
  onAddEventForDay: () => void;
  onOpenTasksWorkspace: () => void;
}

export function CalendarDayView({
  cursorDateKey,
  events,
  deadlines,
  showTaskDeadlines,
  onSelectEvent,
  onAddEventForDay,
  onOpenTasksWorkspace,
}: CalendarDayViewProps) {
  const dayEvents = events.filter((event) => eventOccursOnDateKey(event, cursorDateKey));
  const dayDeadlines = showTaskDeadlines
    ? deadlines.filter((item) => item.dateKey === cursorDateKey)
    : [];

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle pb-3">
        <div>
          <h4 className="text-base font-semibold text-text-primary">
            {formatSelectedDayHeading(cursorDateKey)}
          </h4>
          <p className="text-xs text-text-muted">
            {dayEvents.length} event{dayEvents.length === 1 ? '' : 's'}
            {showTaskDeadlines
              ? ` · ${dayDeadlines.length} task deadline${dayDeadlines.length === 1 ? '' : 's'}`
              : ''}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={onAddEventForDay}>
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          <span>Add event</span>
        </Button>
      </div>

      {/* Events section */}
      <div className="flex flex-col gap-2">
        <span className="text-xs font-semibold text-text-secondary">Scheduled Events</span>
        {dayEvents.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border-subtle bg-bg/40 px-4 py-6 text-center text-xs text-text-muted">
            Nothing scheduled for this day yet.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {dayEvents.map((event) => {
              const cat = getCalendarCategoryMeta(event.category);
              return (
                <li key={event.id}>
                  <button
                    type="button"
                    onClick={() => onSelectEvent(event)}
                    className="flex w-full items-start gap-4 rounded-lg border border-border-subtle bg-bg/40 p-3.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <span className="w-[92px] shrink-0 pt-0.5 text-xs font-medium text-text-secondary tabular-nums">
                      {formatEventTimeRange(event)}
                    </span>
                    <span
                      className={cn('mt-0.5 h-10 w-[3px] shrink-0 rounded-pill', cat.barClass)}
                      aria-hidden="true"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-text-primary">
                          {event.title}
                        </span>
                        {event.recurrence ? (
                          <Repeat size={12.5} strokeWidth={2} className="shrink-0 text-text-muted" aria-label="Recurring event" />
                        ) : null}
                      </div>
                      {event.description ? (
                        <p className="m-0 line-clamp-2 text-xs text-text-secondary">
                          {event.description}
                        </p>
                      ) : null}
                      {(event.location || event.label) ? (
                        <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-text-muted">
                          {event.location ? (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={11.5} strokeWidth={1.85} aria-hidden="true" />
                              <span>{event.location}</span>
                            </span>
                          ) : null}
                          {event.label ? (
                            <span className="inline-flex items-center gap-1">
                              <Folder size={11.5} strokeWidth={1.85} aria-hidden="true" />
                              <span>{event.label}</span>
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                    <Badge tone={cat.badgeTone} className="shrink-0 rounded-sm px-2 py-0.5 text-[11px]">
                      {cat.label}
                    </Badge>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Task Deadlines section */}
      {showTaskDeadlines ? (
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-text-secondary">
              Task Deadlines <span className="font-normal text-text-muted">(read-only)</span>
            </span>
            <button
              type="button"
              onClick={onOpenTasksWorkspace}
              className="text-xs font-medium text-accent hover:underline"
            >
              Manage in Tasks
            </button>
          </div>
          {dayDeadlines.length === 0 ? (
            <p className="m-0 rounded-lg border border-dashed border-border-subtle bg-bg/40 px-4 py-4 text-center text-xs text-text-muted">
              No task deadlines due on this day.
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {dayDeadlines.map((deadline) => {
                const isDone = deadline.status === 'done';
                return (
                  <li key={deadline.taskId}>
                    <button
                      type="button"
                      onClick={onOpenTasksWorkspace}
                      className="flex w-full items-center gap-3 rounded-md border border-border-subtle bg-bg/40 px-3 py-2 text-left transition-colors hover:bg-surface-hover"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
                          isDone
                            ? 'border-accent bg-accent text-text-on-accent'
                            : 'border-border-strong bg-transparent',
                        )}
                      >
                        {isDone ? <Check size={11} strokeWidth={2.7} /> : null}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-xs',
                          isDone ? 'text-text-muted line-through' : 'font-medium text-text-primary',
                        )}
                      >
                        {deadline.title}
                      </span>
                      {deadline.projectName ? (
                        <Badge tone="neutral" className="shrink-0 px-1.5 py-0 text-[10.5px]">
                          {deadline.projectName}
                        </Badge>
                      ) : null}
                      <span
                        className={cn(
                          'shrink-0 text-xs tabular-nums',
                          isDone ? 'text-text-muted' : deadline.isOverdue ? 'font-medium text-danger' : 'text-text-secondary',
                        )}
                      >
                        {deadline.timeLabel}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
