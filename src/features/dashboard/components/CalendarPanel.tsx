import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, CheckSquare, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useCalendarStore } from '../../../stores/calendarStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import { cn } from '../../../utils/cn.ts';
import {
  buildCombinedScheduleForDay,
  buildMondayWeekDays,
  formatCalendarMonthYear,
  getCalendarCategoryMeta,
  getLocalDateKey,
  parseLocalDateKey,
} from '../../calendar/calendarHelpers.ts';

const MAX_DASHBOARD_SCHEDULE_ITEMS = 5;

export function CalendarPanel() {
  const navigate = useAppStore((state) => state.navigate);
  const setSelectedDateKey = useCalendarStore((state) => state.setSelectedDateKey);
  const setCursorDateKey = useCalendarStore((state) => state.setCursorDateKey);

  const events = useCalendarStore((state) => state.events);
  const calendarLoading = useCalendarStore((state) => state.loading);
  const calendarError = useCalendarStore((state) => state.error);
  const tasks = useTasksStore((state) => state.tasks);

  const [todayKey] = useState(() => getLocalDateKey(new Date()));
  const [selectedDayKey, setSelectedDayKey] = useState<string>(todayKey);
  const [weekAnchorKey, setWeekAnchorKey] = useState<string>(todayKey);

  const weekDays = useMemo(() => buildMondayWeekDays(weekAnchorKey), [weekAnchorKey]);
  const monthLabel = useMemo(
    () => formatCalendarMonthYear(weekDays[3]?.date ?? parseLocalDateKey(weekAnchorKey)),
    [weekDays, weekAnchorKey],
  );

  const scheduleItems = useMemo(
    () => buildCombinedScheduleForDay(events, tasks, selectedDayKey),
    [events, tasks, selectedDayKey],
  );

  const visibleItems = scheduleItems.slice(0, MAX_DASHBOARD_SCHEDULE_ITEMS);
  const extraCount = Math.max(0, scheduleItems.length - MAX_DASHBOARD_SCHEDULE_ITEMS);

  function stepWeek(delta: number) {
    const anchor = parseLocalDateKey(weekAnchorKey);
    anchor.setDate(anchor.getDate() + delta * 7);
    const nextKey = getLocalDateKey(anchor);
    setWeekAnchorKey(nextKey);
    setSelectedDayKey(nextKey);
  }

  function openCalendarForDay(dayKey: string) {
    setSelectedDateKey(dayKey);
    setCursorDateKey(dayKey);
    navigate('calendar');
  }

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => openCalendarForDay(selectedDayKey)}
          className="flex min-w-0 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          title="Open Calendar"
        >
          <CalendarIcon size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Calendar</h3>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-1 text-xs font-medium text-text-secondary whitespace-nowrap">
            {monthLabel}
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => stepWeek(-1)}
            aria-label="Previous week"
            title="Previous week"
            className="h-6 w-6"
          >
            <ChevronLeft size={14} strokeWidth={1.9} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={() => stepWeek(1)}
            aria-label="Next week"
            title="Next week"
            className="h-6 w-6"
          >
            <ChevronRight size={14} strokeWidth={1.9} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* 7-day strip (Mon–Sun) */}
      <div
        role="group"
        aria-label="Calendar week strip"
        className="grid grid-cols-7 gap-1 border-b border-border-subtle pb-3"
      >
        {weekDays.map((day) => {
          const isSelected = day.key === selectedDayKey;
          const isToday = day.key === todayKey;
          const weekdayLabel = day.date.toLocaleDateString('en-US', { weekday: 'short' });
          return (
            <button
              key={day.key}
              type="button"
              onClick={() => setSelectedDayKey(day.key)}
              aria-pressed={isSelected}
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 rounded-md border py-1.5 transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                isSelected
                  ? 'border-accent-secondary bg-accent-secondary text-text-on-accent'
                  : isToday
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <span
                className={cn(
                  'text-[10px] font-medium',
                  isSelected ? 'text-text-on-accent/80' : 'text-text-muted',
                )}
              >
                {weekdayLabel}
              </span>
              <span className="text-xs font-semibold tabular-nums">{day.date.getDate()}</span>
            </button>
          );
        })}
      </div>

      {/* Combined schedule timeline (Calendar events + Task deadlines) */}
      {calendarError ? (
        <p role="alert" className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
          {calendarError}
        </p>
      ) : calendarLoading && events.length === 0 ? (
        <p className="m-0 py-4 text-center text-xs text-text-muted">Loading schedule…</p>
      ) : visibleItems.length === 0 ? (
        <p className="m-0 py-5 text-center text-xs text-text-muted">
          No events or task deadlines scheduled for this day.
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0" aria-label="Upcoming events and task deadlines">
          {visibleItems.map((item) => {
            if (item.kind === 'event') {
              const cat = getCalendarCategoryMeta(item.category);
              return (
                <li key={item.key}>
                  <button
                    type="button"
                    onClick={() => openCalendarForDay(item.dateKey)}
                    className="flex w-full items-center gap-3 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <span className="w-11 shrink-0 text-xs font-medium text-text-muted tabular-nums">
                      {item.timeLabel}
                    </span>
                    <span
                      className={cn('h-4 w-0.5 shrink-0 rounded-pill', cat.barClass)}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">
                      {item.title}
                    </span>
                    <span className={cn('shrink-0 text-[11px] font-medium', cat.textClass)}>
                      {cat.label}
                    </span>
                  </button>
                </li>
              );
            }

            const isDone = item.status === 'done';
            return (
              <li key={item.key}>
                <button
                  type="button"
                  onClick={() => navigate('tasks')}
                  title="Task deadline — click to open Tasks"
                  className="flex w-full items-center gap-3 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                >
                  <span
                    className={cn(
                      'w-11 shrink-0 text-xs font-medium tabular-nums',
                      isDone
                        ? 'text-text-muted'
                        : item.isOverdue
                          ? 'text-danger'
                          : 'text-text-muted',
                    )}
                  >
                    {item.timeLabel}
                  </span>
                  <CheckSquare
                    size={12}
                    strokeWidth={1.9}
                    className={cn('shrink-0', isDone ? 'text-accent' : 'text-text-muted')}
                    aria-hidden="true"
                  />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate text-sm',
                      isDone ? 'text-text-muted line-through' : 'font-medium text-text-primary',
                    )}
                  >
                    {item.title}
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-text-secondary">
                    Task
                  </span>
                </button>
              </li>
            );
          })}

          {extraCount > 0 ? (
            <li>
              <button
                type="button"
                onClick={() => openCalendarForDay(selectedDayKey)}
                className="w-full rounded-md px-2 py-1 text-left text-[11px] font-medium text-accent hover:bg-surface-hover"
              >
                +{extraCount} more in Calendar
              </button>
            </li>
          ) : null}
        </ul>
      )}
    </Card>
  );
}
