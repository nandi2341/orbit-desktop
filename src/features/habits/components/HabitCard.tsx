import { CalendarDays, Check, Flame, Pencil } from 'lucide-react';
import { Card } from '../../../components/ui/index.ts';
import type { HabitWithStatus } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatScheduleLabel,
  formatStreakLabel,
  getHabitIconComponent,
  HABIT_COLOR_META,
} from '../habitsHelpers.ts';

export interface HabitCardProps {
  item: HabitWithStatus;
  todayDate: string;
  onToggleLog: (habitId: string, logDate: string) => void;
  onEdit: (item: HabitWithStatus) => void;
}

export function HabitCard({
  item,
  todayDate,
  onToggleLog,
  onEdit,
}: HabitCardProps) {
  const { habit, isScheduledToday, completedToday, currentStreak, weekDays } = item;
  const colorMeta = HABIT_COLOR_META[habit.colorToken] ?? HABIT_COLOR_META.blue;
  const Icon = getHabitIconComponent(habit.icon);

  return (
    <Card
      variant="default"
      padding="md"
      className="flex min-w-0 flex-col gap-4"
    >
      {/* Top bar: icon badge + complete toggle + edit */}
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border',
            colorMeta.badgeClass,
          )}
        >
          <Icon size={19} strokeWidth={1.85} aria-hidden="true" />
        </span>

        <div className="flex shrink-0 items-center gap-1.5">
          {isScheduledToday ? (
            <button
              type="button"
              onClick={() => onToggleLog(habit.id, todayDate)}
              aria-pressed={completedToday}
              aria-label={
                completedToday
                  ? `Mark ${habit.name} as incomplete for today`
                  : `Mark ${habit.name} as complete for today`
              }
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                completedToday
                  ? colorMeta.doneButtonClass
                  : 'border-border-strong bg-bg/50 text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Check size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>{completedToday ? 'Done' : 'Complete'}</span>
            </button>
          ) : (
            <span className="inline-flex h-8 items-center rounded-md border border-border-subtle bg-bg/40 px-2.5 text-[11px] font-medium text-text-muted">
              Not today
            </span>
          )}

          <button
            type="button"
            onClick={() => onEdit(item)}
            aria-label={`Edit ${habit.name}`}
            title={`Edit ${habit.name}`}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <Pencil size={14} strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Title & description */}
      <div className="flex min-w-0 flex-col gap-1">
        <h3 className="truncate text-[15px] font-semibold text-text-primary">
          {habit.name}
        </h3>
        <p className="line-clamp-2 min-h-[2.25rem] text-xs leading-relaxed text-text-secondary">
          {habit.description || 'No description added.'}
        </p>
      </div>

      {/* Schedule & streak meta row */}
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 text-text-muted">
          <CalendarDays size={13} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
          <span className="truncate">{formatScheduleLabel(habit.scheduleDays)}</span>
        </span>

        <span className="flex shrink-0 items-center gap-1 font-medium text-warning tabular-nums">
          <Flame size={13} strokeWidth={1.9} className="shrink-0" aria-hidden="true" />
          <span>{formatStreakLabel(currentStreak)}</span>
        </span>
      </div>

      {/* 7-day circle strip Mon..Sun */}
      <div
        className="grid grid-cols-7 gap-1 border-t border-border-subtle pt-3"
        role="group"
        aria-label={`${habit.name} weekly log`}
      >
        {weekDays.map((day) => {
          const canToggle = day.scheduled && !day.isFuture;
          return (
            <div key={day.date} className="flex flex-col items-center gap-1.5">
              <span
                className={cn(
                  'text-[10px]',
                  day.isToday ? 'font-semibold text-text-primary' : 'text-text-muted',
                )}
              >
                {day.label}
              </span>

              {!day.scheduled ? (
                <span
                  aria-label={`${day.label}: not scheduled`}
                  className="inline-flex h-7 w-7 items-center justify-center text-xs text-text-muted"
                >
                  -
                </span>
              ) : canToggle ? (
                <button
                  type="button"
                  onClick={() => onToggleLog(habit.id, day.date)}
                  aria-pressed={day.completed}
                  aria-label={`${habit.name} on ${day.label} (${day.date}): ${day.completed ? 'completed, click to undo' : 'incomplete, click to complete'}`}
                  title={`${day.label} (${day.date})`}
                  className={cn(
                    'inline-flex h-7 w-7 items-center justify-center rounded-pill border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    day.completed
                      ? colorMeta.filledCircleClass
                      : day.isToday
                        ? cn('border-2 bg-transparent hover:bg-surface-hover', colorMeta.todayRingClass)
                        : 'border-border-strong bg-transparent text-text-muted hover:border-accent-border hover:bg-surface-hover',
                  )}
                >
                  {day.completed ? (
                    <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                  ) : null}
                </button>
              ) : (
                <span
                  aria-label={`${day.label}: upcoming`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-pill border border-border-subtle bg-surface-elevated/40"
                />
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
