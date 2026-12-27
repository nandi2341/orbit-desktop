import { useMemo } from 'react';
import { Check, Folder, MapPin, Repeat } from 'lucide-react';
import { Badge } from '../../../components/ui/index.ts';
import type { CalendarEvent } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatEventTimeRange,
  formatSelectedDayHeading,
  getCalendarCategoryMeta,
  getLocalDateKey,
  parseLocalDateKey,
  type CalendarTaskDeadlineItem,
} from '../calendarHelpers.ts';

interface CalendarAgendaViewProps {
  cursorDateKey: string;
  todayKey: string;
  events: readonly CalendarEvent[];
  deadlines: readonly CalendarTaskDeadlineItem[];
  showTaskDeadlines: boolean;
  onSelectDate: (dateKey: string) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onOpenTasksWorkspace: () => void;
}

type AgendaEntry =
  | { kind: 'event'; sortMs: number; event: CalendarEvent }
  | { kind: 'task'; sortMs: number; deadline: CalendarTaskDeadlineItem };

export function CalendarAgendaView({
  cursorDateKey,
  todayKey,
  events,
  deadlines,
  showTaskDeadlines,
  onSelectDate,
  onSelectEvent,
  onOpenTasksWorkspace,
}: CalendarAgendaViewProps) {
  const groups = useMemo(() => {
    const cursor = parseLocalDateKey(cursorDateKey);
    const year = cursor.getFullYear();
    const month = cursor.getMonth();
    const monthStart = new Date(year, month, 1, 0, 0, 0, 0).getTime();
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59, 999).getTime();

    const byDate = new Map<string, AgendaEntry[]>();

    for (const ev of events) {
      const startMs = Date.parse(ev.startAt);
      const endMs = Date.parse(ev.endAt);
      if (Number.isNaN(startMs) || Number.isNaN(endMs)) continue;
      if (endMs < monthStart || startMs > monthEnd) continue;
      const key = getLocalDateKey(new Date(Math.max(startMs, monthStart)));
      const list = byDate.get(key) ?? [];
      list.push({ kind: 'event', sortMs: startMs, event: ev });
      byDate.set(key, list);
    }

    if (showTaskDeadlines) {
      for (const deadline of deadlines) {
        const dueMs = Date.parse(deadline.dueAt);
        if (Number.isNaN(dueMs) || dueMs < monthStart || dueMs > monthEnd) continue;
        const list = byDate.get(deadline.dateKey) ?? [];
        list.push({ kind: 'task', sortMs: dueMs, deadline });
        byDate.set(deadline.dateKey, list);
      }
    }

    return Array.from(byDate.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, entries]) => ({
        dateKey,
        entries: entries.sort((a, b) => a.sortMs - b.sortMs),
      }));
  }, [cursorDateKey, events, deadlines, showTaskDeadlines]);

  if (groups.length === 0) {
    return (
      <div className="flex items-center justify-center px-5 py-16 text-center text-xs text-text-muted">
        No events or task deadlines match this month&apos;s filters.
      </div>
    );
  }

  return (
    <div className="flex flex-col divide-y divide-border-subtle">
      {groups.map((group) => {
        const isToday = group.dateKey === todayKey;
        return (
          <div key={group.dateKey} className="flex flex-col gap-2 px-5 py-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectDate(group.dateKey)}
                className="text-left text-xs font-semibold text-text-primary hover:text-accent"
              >
                {formatSelectedDayHeading(group.dateKey)}
              </button>
              {isToday ? (
                <Badge tone="accent" className="px-2 py-0 text-[10.5px]">
                  Today
                </Badge>
              ) : null}
            </div>

            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {group.entries.map((entry) => {
                if (entry.kind === 'event') {
                  const ev = entry.event;
                  const cat = getCalendarCategoryMeta(ev.category);
                  return (
                    <li key={`ev-${ev.id}`}>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectDate(group.dateKey);
                          onSelectEvent(ev);
                        }}
                        className="flex w-full items-center gap-3.5 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:border-border-subtle hover:bg-surface-hover"
                      >
                        <span className="w-[88px] shrink-0 text-xs text-text-secondary tabular-nums">
                          {formatEventTimeRange(ev)}
                        </span>
                        <span className={cn('h-6 w-[3px] shrink-0 rounded-pill', cat.barClass)} aria-hidden="true" />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="inline-flex items-center gap-1.5 truncate text-xs font-semibold text-text-primary">
                            <span className="truncate">{ev.title}</span>
                            {ev.recurrence ? <Repeat size={11.5} className="shrink-0 text-text-muted" aria-hidden="true" /> : null}
                          </span>
                          {(ev.location || ev.label) ? (
                            <span className="flex items-center gap-2 text-[11px] text-text-muted">
                              {ev.location ? (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin size={10.5} aria-hidden="true" />
                                  {ev.location}
                                </span>
                              ) : null}
                              {ev.label ? (
                                <span className="inline-flex items-center gap-1">
                                  <Folder size={10.5} aria-hidden="true" />
                                  {ev.label}
                                </span>
                              ) : null}
                            </span>
                          ) : null}
                        </div>
                        <Badge tone={cat.badgeTone} className="shrink-0 rounded-sm px-2 py-0.5 text-[10.5px]">
                          {cat.label}
                        </Badge>
                      </button>
                    </li>
                  );
                }

                const deadline = entry.deadline;
                const isDone = deadline.status === 'done';
                return (
                  <li key={`task-${deadline.taskId}`}>
                    <button
                      type="button"
                      onClick={onOpenTasksWorkspace}
                      title="Task deadline — managed in Tasks"
                      className="flex w-full items-center gap-3.5 rounded-lg border border-transparent px-2 py-2 text-left transition-colors hover:border-border-subtle hover:bg-surface-hover"
                    >
                      <span
                        className={cn(
                          'w-[88px] shrink-0 text-xs tabular-nums',
                          isDone ? 'text-text-muted' : deadline.isOverdue ? 'font-medium text-danger' : 'text-text-secondary',
                        )}
                      >
                        {deadline.timeLabel}
                      </span>
                      <span
                        aria-hidden="true"
                        className={cn(
                          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
                          isDone ? 'border-accent bg-accent text-text-on-accent' : 'border-border-strong bg-transparent',
                        )}
                      >
                        {isDone ? <Check size={10.5} strokeWidth={2.7} /> : null}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-xs',
                          isDone ? 'text-text-muted line-through' : 'font-medium text-text-primary',
                        )}
                      >
                        {deadline.title}
                      </span>
                      <Badge tone="neutral" className="shrink-0 rounded-sm px-2 py-0.5 text-[10.5px]">
                        Task
                      </Badge>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
