import {
  Calendar as CalendarIcon,
  Check,
  Folder,
  MapPin,
  Plus,
  Repeat,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import type { CalendarEvent } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatEventTimeRange,
  formatSelectedDayHeading,
  getCalendarCategoryMeta,
  type CalendarTaskDeadlineItem,
} from '../calendarHelpers.ts';

interface CalendarSelectedDayPanelProps {
  selectedDateKey: string;
  events: readonly CalendarEvent[];
  deadlines: readonly CalendarTaskDeadlineItem[];
  onEditEvent: (event: CalendarEvent) => void;
  onAddEventForDay: () => void;
  onOpenTasksWorkspace: () => void;
}

/**
 * Selected Day Detail Card matching `design/reference/05-calendar/calendar_2.jpg`.
 * Left column: editable Calendar events owned by `useCalendarStore`.
 * Right column: read-only Task deadline projections derived from `useTasksStore`.
 * Clicking any task or "+ Add task" navigates to the Tasks workspace so Calendar
 * never mutates or duplicates Task records directly.
 */
export function CalendarSelectedDayPanel({
  selectedDateKey,
  events,
  deadlines,
  onEditEvent,
  onAddEventForDay,
  onOpenTasksWorkspace,
}: CalendarSelectedDayPanelProps) {
  const heading = formatSelectedDayHeading(selectedDateKey);

  return (
    <section
      aria-label={`Schedule for ${heading}`}
      className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-5 py-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <CalendarIcon
            size={16}
            strokeWidth={1.85}
            className="shrink-0 text-accent"
            aria-hidden="true"
          />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">{heading}</h3>
        </div>
      </div>

      {/* Two-column split */}
      <div className="grid grid-cols-1 divide-y divide-border-subtle lg:grid-cols-2 lg:divide-x lg:divide-y-0">
        {/* Left: Events */}
        <div className="flex min-w-0 flex-col gap-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-[13px] font-semibold text-text-primary">
              Events <span className="text-text-muted">· {events.length}</span>
            </h4>
            <Button
              variant="ghost"
              size="sm"
              onClick={onAddEventForDay}
              className="h-6 px-2 text-xs text-accent hover:text-accent-hover"
            >
              <Plus size={13} strokeWidth={2.1} aria-hidden="true" />
              <span>Add event</span>
            </Button>
          </div>

          {events.length === 0 ? (
            <div className="flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle bg-bg/40 px-4 py-6 text-center">
              <p className="m-0 text-xs text-text-muted">No events scheduled for this day.</p>
              <Button variant="secondary" size="sm" onClick={onAddEventForDay}>
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                <span>Add event</span>
              </Button>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Events for selected day">
              {events.map((event) => {
                const cat = getCalendarCategoryMeta(event.category);
                return (
                  <li key={event.id}>
                    <button
                      type="button"
                      onClick={() => onEditEvent(event)}
                      className="flex w-full items-center gap-3.5 rounded-lg border border-transparent px-2 py-2.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                    >
                      <span className="w-[88px] shrink-0 text-xs font-medium text-text-secondary tabular-nums">
                        {formatEventTimeRange(event)}
                      </span>

                      <span
                        className={cn('h-8 w-[3px] shrink-0 rounded-pill', cat.barClass)}
                        aria-hidden="true"
                      />

                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="truncate text-[13.5px] font-semibold text-text-primary">
                            {event.title}
                          </span>
                          {event.recurrence ? (
                            <Repeat
                              size={12}
                              strokeWidth={2}
                              className="shrink-0 text-text-muted"
                              aria-label="Recurring event"
                            />
                          ) : null}
                        </div>

                        {(event.location || event.label) ? (
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-text-muted">
                            {event.location ? (
                              <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                <MapPin size={11} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
                                <span className="truncate">{event.location}</span>
                              </span>
                            ) : null}
                            {event.label ? (
                              <span className="inline-flex min-w-0 items-center gap-1 truncate">
                                <Folder size={11} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
                                <span className="truncate">{event.label}</span>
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

        {/* Right: Tasks (Read-only projection from useTasksStore) */}
        <div className="flex min-w-0 flex-col gap-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h4 className="text-[13px] font-semibold text-text-primary">
                Tasks <span className="text-text-muted">· {deadlines.length}</span>
              </h4>
              <span className="text-[10.5px] text-text-muted" title="Read-only deadline projection from Tasks">
                Read-only
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={onOpenTasksWorkspace}
              className="h-6 px-2 text-xs text-accent hover:text-accent-hover"
              title="Open Tasks workspace to create or manage tasks"
            >
              <Plus size={13} strokeWidth={2.1} aria-hidden="true" />
              <span>Add task</span>
            </Button>
          </div>

          {deadlines.length === 0 ? (
            <div className="flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle bg-bg/40 px-4 py-6 text-center">
              <p className="m-0 text-xs text-text-muted">No task deadlines due on this day.</p>
              <Button variant="secondary" size="sm" onClick={onOpenTasksWorkspace}>
                <span>Open Tasks</span>
              </Button>
            </div>
          ) : (
            <ul
              className="m-0 flex list-none flex-col gap-1 p-0"
              aria-label="Read-only task deadlines for selected day"
            >
              {deadlines.map((deadline) => {
                const isDone = deadline.status === 'done';
                return (
                  <li key={deadline.taskId}>
                    <button
                      type="button"
                      onClick={onOpenTasksWorkspace}
                      title="Task deadline (managed in Tasks workspace)"
                      className="flex w-full items-center gap-3 rounded-lg border border-transparent px-2.5 py-2.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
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
                          'min-w-0 flex-1 truncate text-[13.5px]',
                          isDone ? 'text-text-muted line-through' : 'font-medium text-text-primary',
                        )}
                      >
                        {deadline.title}
                      </span>

                      <span
                        className={cn(
                          'shrink-0 text-xs font-medium tabular-nums',
                          isDone
                            ? 'text-text-muted'
                            : deadline.isOverdue
                              ? 'text-danger'
                              : 'text-text-secondary',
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
      </div>
    </section>
  );
}
