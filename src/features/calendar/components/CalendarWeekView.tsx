import { useMemo } from 'react';
import { SquareCheck } from 'lucide-react';
import type { CalendarEvent } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  buildMondayWeekDays,
  eventOccursOnDateKey,
  formatTimeHHMM,
  getCalendarCategoryMeta,
  type CalendarTaskDeadlineItem,
} from '../calendarHelpers.ts';

interface CalendarWeekViewProps {
  cursorDateKey: string;
  selectedDateKey: string;
  todayKey: string;
  events: readonly CalendarEvent[];
  deadlines: readonly CalendarTaskDeadlineItem[];
  showTaskDeadlines: boolean;
  onSelectDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onOpenTasksWorkspace: () => void;
}

export function CalendarWeekView({
  cursorDateKey,
  selectedDateKey,
  todayKey,
  events,
  deadlines,
  showTaskDeadlines,
  onSelectDate,
  onSelectEvent,
  onOpenTasksWorkspace,
}: CalendarWeekViewProps) {
  const weekDays = useMemo(() => buildMondayWeekDays(cursorDateKey), [cursorDateKey]);

  return (
    <div className="overflow-x-auto">
      <div className="grid min-w-[740px] grid-cols-7 divide-x divide-border-subtle">
        {weekDays.map((day) => {
          const isToday = day.key === todayKey;
          const isSelected = day.key === selectedDateKey;
          const dayEvents = events.filter((event) => eventOccursOnDateKey(event, day.key));
          const dayDeadlines = showTaskDeadlines
            ? deadlines.filter((item) => item.dateKey === day.key)
            : [];

          return (
            <div
              key={day.key}
              onClick={() => onSelectDate(day.key)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  onSelectDate(day.key);
                }
              }}
              tabIndex={0}
              role="region"
              aria-label={day.date.toLocaleDateString('en-US', {
                weekday: 'long',
                month: 'short',
                day: 'numeric',
              })}
              className={cn(
                'flex min-h-[300px] cursor-pointer flex-col gap-2 p-2.5 transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring',
                isSelected ? 'bg-accent-soft/35' : 'bg-surface hover:bg-surface-hover/50',
              )}
            >
              {/* Column day header */}
              <div className="flex flex-col items-center gap-1 border-b border-border-subtle/70 pb-2">
                <span className="text-[11px] font-medium text-text-muted">
                  {day.date.toLocaleDateString('en-US', { weekday: 'short' })}
                </span>
                <span
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-pill text-xs font-semibold tabular-nums',
                    isToday
                      ? 'bg-accent text-text-on-accent'
                      : isSelected
                        ? 'border border-accent-border bg-accent-soft text-accent'
                        : 'text-text-primary',
                  )}
                >
                  {day.date.getDate()}
                </span>
              </div>

              {/* Events */}
              <div className="flex flex-1 flex-col gap-1.5">
                {dayEvents.map((ev) => {
                  const cat = getCalendarCategoryMeta(ev.category);
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectDate(day.key);
                        onSelectEvent(ev);
                      }}
                      className={cn(
                        'flex flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                        cat.pillClass,
                      )}
                    >
                      <span className="truncate text-[11px] font-semibold">{ev.title}</span>
                      <span className="text-[10px] opacity-85 tabular-nums">
                        {ev.allDay ? 'All day' : formatTimeHHMM(ev.startAt)}
                      </span>
                    </button>
                  );
                })}

                {showTaskDeadlines && dayDeadlines.length > 0 ? (
                  <div className="mt-1 flex flex-col gap-1 border-t border-border-subtle/70 pt-1.5">
                    {dayDeadlines.map((deadline) => {
                      const isDone = deadline.status === 'done';
                      return (
                        <button
                          key={deadline.taskId}
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            onOpenTasksWorkspace();
                          }}
                          title="Read-only task deadline — click to open Tasks"
                          className={cn(
                            'flex items-center gap-1 rounded-sm border border-border-subtle bg-bg/70 px-1.5 py-1 text-left text-[10.5px] transition-colors hover:bg-surface-hover',
                            isDone ? 'text-text-muted line-through' : 'text-text-secondary',
                          )}
                        >
                          <SquareCheck
                            size={11}
                            strokeWidth={1.9}
                            className={cn('shrink-0', isDone ? 'text-accent' : 'text-text-muted')}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1 truncate">{deadline.title}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}

                {dayEvents.length === 0 && dayDeadlines.length === 0 ? (
                  <span className="py-4 text-center text-[10.5px] text-text-muted/65">Free</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
