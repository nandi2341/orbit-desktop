import { useMemo } from 'react';
import { SquareCheck } from 'lucide-react';
import type { CalendarEvent } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  buildMondayMonthGrid,
  eventOccursOnDateKey,
  getCalendarCategoryMeta,
  getLocalDateKey,
  MONDAY_WEEKDAYS,
  parseLocalDateKey,
  type CalendarTaskDeadlineItem,
} from '../calendarHelpers.ts';

interface CalendarMonthViewProps {
  cursorDateKey: string;
  selectedDateKey: string;
  todayKey: string;
  events: readonly CalendarEvent[];
  deadlines: readonly CalendarTaskDeadlineItem[];
  showTaskDeadlines: boolean;
  onSelectDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
}

const MAX_VISIBLE_EVENT_PILLS = 2;

export function CalendarMonthView({
  cursorDateKey,
  selectedDateKey,
  todayKey,
  events,
  deadlines,
  showTaskDeadlines,
  onSelectDate,
  onSelectEvent,
}: CalendarMonthViewProps) {
  const cursorDate = useMemo(() => parseLocalDateKey(cursorDateKey), [cursorDateKey]);
  const cells = useMemo(
    () => buildMondayMonthGrid(cursorDate.getFullYear(), cursorDate.getMonth()),
    [cursorDate],
  );

  const deadlineCountByDay = useMemo(() => {
    const map = new Map<string, number>();
    if (!showTaskDeadlines) return map;
    for (const item of deadlines) {
      map.set(item.dateKey, (map.get(item.dateKey) ?? 0) + 1);
    }
    return map;
  }, [deadlines, showTaskDeadlines]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const cell of cells) {
      const matched = events.filter((event) => eventOccursOnDateKey(event, cell.key));
      if (matched.length > 0) {
        map.set(cell.key, matched);
      }
    }
    return map;
  }, [cells, events]);

  return (
    <div className="overflow-x-auto">
      <div className="min-w-[680px]">
        {/* Weekday header (Monday–Sunday) */}
        <div className="grid grid-cols-7 border-b border-border-subtle bg-bg/45">
          {MONDAY_WEEKDAYS.map((day) => (
            <div
              key={day}
              className="px-2.5 py-2 text-left text-[11px] font-medium text-text-muted"
            >
              {day}
            </div>
          ))}
        </div>

        {/* Calendar day cells */}
        <div
          role="grid"
          aria-label={`Month calendar for ${cursorDate.toLocaleDateString('en-US', {
            month: 'long',
            year: 'numeric',
          })}`}
          className="grid grid-cols-7"
        >
          {cells.map((cell) => {
            const key = cell.key || getLocalDateKey(cell.date);
            const isToday = key === todayKey;
            const isSelected = key === selectedDateKey;
            const dayEvents = eventsByDay.get(key) ?? [];
            const visibleEvents = dayEvents.slice(0, MAX_VISIBLE_EVENT_PILLS);
            const overflowCount = Math.max(0, dayEvents.length - MAX_VISIBLE_EVENT_PILLS);
            const taskCount = deadlineCountByDay.get(key) ?? 0;

            return (
              <div
                key={key}
                role="gridcell"
                aria-selected={isSelected}
                onClick={() => onSelectDate(key)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    onSelectDate(key);
                  }
                }}
                tabIndex={0}
                className={cn(
                  'group relative flex min-h-[104px] cursor-pointer flex-col gap-1.5 border-r border-b border-border-subtle p-2 text-left transition-colors duration-[var(--duration-fast)] focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring [&:nth-child(7n)]:border-r-0',
                  cell.inCurrentMonth ? 'bg-surface' : 'bg-bg/40',
                  isSelected && 'bg-accent-soft/45 ring-1 ring-inset ring-accent-border',
                  !isSelected && 'hover:bg-surface-hover/65',
                )}
              >
                {/* Top row: Day number + Task count + overflow */}
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={cn(
                      'inline-flex h-6 min-w-6 items-center justify-center rounded-pill px-1 text-xs tabular-nums',
                      isToday
                        ? 'bg-accent font-semibold text-text-on-accent'
                        : cell.inCurrentMonth
                          ? 'font-semibold text-text-primary'
                          : 'font-medium text-text-muted/55',
                    )}
                  >
                    {cell.date.getDate()}
                  </span>

                  <div className="flex items-center gap-1.5 text-[10.5px] text-text-muted tabular-nums">
                    {showTaskDeadlines && taskCount > 0 ? (
                      <span
                        className="inline-flex items-center gap-0.5 text-text-secondary"
                        title={`${taskCount} task deadline${taskCount === 1 ? '' : 's'}`}
                      >
                        <SquareCheck size={11} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
                        <span>{taskCount}</span>
                      </span>
                    ) : null}
                    {overflowCount > 0 ? (
                      <span className="font-medium text-text-secondary" title={`${overflowCount} more event${overflowCount === 1 ? '' : 's'}`}>
                        +{overflowCount}
                      </span>
                    ) : null}
                  </div>
                </div>

                {/* Event pills */}
                <div className="flex min-w-0 flex-col gap-1">
                  {visibleEvents.map((ev) => {
                    const cat = getCalendarCategoryMeta(ev.category);
                    return (
                      <button
                        key={ev.id}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectDate(key);
                          onSelectEvent(ev);
                        }}
                        title={`${ev.title} (${cat.label})`}
                        className={cn(
                          'flex w-full min-w-0 items-center gap-1.5 rounded-[5px] border px-1.5 py-0.5 text-left text-[11px] font-medium transition-opacity duration-[var(--duration-fast)] hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring',
                          cat.pillClass,
                          !cell.inCurrentMonth && 'opacity-65',
                        )}
                      >
                        <span
                          className={cn('h-1.5 w-1.5 shrink-0 rounded-pill', cat.dotClass)}
                          aria-hidden="true"
                        />
                        <span className="truncate">{ev.title}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
