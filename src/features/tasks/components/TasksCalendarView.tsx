import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { projectTaskDeadlines } from '../../../services/projections.ts';
import type { Task } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  buildCalendarMonthGrid,
  getLocalDateKey,
  isSameLocalDay,
  PRIORITY_META,
} from '../tasksHelpers.ts';

interface TasksCalendarViewProps {
  tasks: readonly Task[];
  nowMs: number;
  onSelectTask: (task: Task) => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/**
 * Read-only task deadline projection inside the Tasks workspace.
 * Reuses `projectTaskDeadlines` so zero task records are ever duplicated.
 */
export function TasksCalendarView({ tasks, nowMs, onSelectTask }: TasksCalendarViewProps) {
  const today = useMemo(() => new Date(nowMs), [nowMs]);
  const [cursorYear, setCursorYear] = useState(today.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(today.getMonth());

  const monthLabel = useMemo(
    () =>
      new Date(cursorYear, cursorMonth, 1).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
      }),
    [cursorYear, cursorMonth],
  );

  const cells = useMemo(
    () => buildCalendarMonthGrid(cursorYear, cursorMonth),
    [cursorYear, cursorMonth],
  );

  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);

  const deadlinesByDay = useMemo(() => {
    const map = new Map<string, ReturnType<typeof projectTaskDeadlines>>();
    for (const deadline of projectTaskDeadlines(tasks)) {
      const key = getLocalDateKey(new Date(deadline.dueAt));
      const list = map.get(key) ?? [];
      list.push(deadline);
      map.set(key, list);
    }
    return map;
  }, [tasks]);

  function stepMonth(delta: number) {
    const next = new Date(cursorYear, cursorMonth + delta, 1);
    setCursorYear(next.getFullYear());
    setCursorMonth(next.getMonth());
  }

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-text-primary">{monthLabel}</h3>
          <span className="text-[11px] text-text-muted">
            Task deadlines projection (full Calendar arrives in Phase 4)
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setCursorYear(today.getFullYear());
              setCursorMonth(today.getMonth());
            }}
          >
            Today
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Previous month"
            onClick={() => stepMonth(-1)}
          >
            <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="Next month"
            onClick={() => stepMonth(1)}
          >
            <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-border-subtle">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-7 border-b border-border-subtle bg-bg/60">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="px-2.5 py-2 text-center text-[11px] font-medium text-text-muted"
              >
                {day}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7">
            {cells.map((cell) => {
              const isToday = isSameLocalDay(cell.date, today);
              const dayItems = deadlinesByDay.get(cell.key) ?? [];

              return (
                <div
                  key={cell.key}
                  className={cn(
                    'flex min-h-[88px] flex-col gap-1 border-r border-b border-border-subtle p-1.5 last:border-r-0 [&:nth-child(7n)]:border-r-0',
                    cell.inCurrentMonth ? 'bg-surface' : 'bg-bg/40',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex h-5 w-5 items-center justify-center rounded-pill text-[11px] tabular-nums',
                      isToday
                        ? 'bg-accent font-semibold text-text-on-accent'
                        : cell.inCurrentMonth
                          ? 'text-text-secondary'
                          : 'text-text-muted/60',
                    )}
                  >
                    {cell.date.getDate()}
                  </span>

                  <div className="flex flex-col gap-1">
                    {dayItems.slice(0, 3).map((item) => {
                      const task = taskById.get(item.taskId);
                      const isDone = item.status === 'done';
                      return (
                        <button
                          key={item.taskId}
                          type="button"
                          onClick={() => task && onSelectTask(task)}
                          className={cn(
                            'w-full truncate rounded-sm border px-1.5 py-0.5 text-left text-[10.5px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring',
                            isDone
                              ? 'border-border-subtle bg-bg/70 text-text-muted line-through'
                              : PRIORITY_META[item.priority].badgeClass,
                          )}
                          title={item.title}
                        >
                          {item.title}
                        </button>
                      );
                    })}
                    {dayItems.length > 3 ? (
                      <span className="px-1 text-[10px] text-text-muted tabular-nums">
                        +{dayItems.length - 3} more
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
