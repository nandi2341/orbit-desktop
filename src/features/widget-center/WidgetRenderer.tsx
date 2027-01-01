import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Flame,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useAppStore } from '../../stores/appStore.ts';
import { useCalendarStore } from '../../stores/calendarStore.ts';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import { useFocusStore } from '../../stores/focusStore.ts';
import { useHabitsStore } from '../../stores/habitsStore.ts';
import { useNotesStore } from '../../stores/notesStore.ts';
import { usePlaybackStore } from '../../stores/playbackStore.ts';
import { useSystemStore } from '../../stores/systemStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import type {
  WidgetBehaviorSettings,
  WidgetId,
} from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import { SingularityCanvas } from '../desktop-customization/SingularityCanvas.tsx';
import { formatClockSeconds } from '../focus/focusHelpers.ts';
import { MusicArtwork } from '../music/index.ts';

export interface WidgetRendererProps {
  widgetId: WidgetId;
  behavior?: WidgetBehaviorSettings;
  compact?: boolean;
  interactive?: boolean;
  livePolling?: boolean;
}

function formatShortTime(date: Date): { clock: string; period: string; fullDate: string } {
  const hours24 = date.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const mins = String(date.getMinutes()).padStart(2, '0');
  const fullDate = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(date);
  return { clock: `${hours12}:${mins}`, period, fullDate };
}

function formatRelativeTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Recently edited';
  const diffMin = Math.max(0, Math.round((Date.now() - parsed) / 60_000));
  if (diffMin < 1) return 'Edited just now';
  if (diffMin < 60) return `Edited ${diffMin} min ago`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `Edited ${diffHours} hr ago`;
  const diffDays = Math.round(diffHours / 24);
  return `Edited ${diffDays}d ago`;
}

function isSameLocalDay(iso: string | null | undefined, ref: Date): boolean {
  if (!iso) return false;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return false;
  return (
    parsed.getFullYear() === ref.getFullYear() &&
    parsed.getMonth() === ref.getMonth() &&
    parsed.getDate() === ref.getDate()
  );
}

function ClockDateWidget({
  paused,
  compact,
  livePolling,
}: {
  paused: boolean;
  compact?: boolean;
  livePolling?: boolean;
}) {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    if (paused || !livePolling) return;
    let timerId: number | null = null;

    function start() {
      if (timerId !== null || document.hidden) return;
      setNow(new Date());
      timerId = window.setInterval(() => {
        if (!document.hidden) {
          setNow(new Date());
        }
      }, 30_000);
    }

    function stop() {
      if (timerId !== null) {
        window.clearInterval(timerId);
        timerId = null;
      }
    }

    function handleVisibility() {
      if (document.hidden) stop();
      else start();
    }

    start();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [paused, livePolling]);

  const { clock, period, fullDate } = formatShortTime(now);

  if (compact) {
    return (
      <div className="flex flex-col items-center justify-center text-center leading-tight">
        <span className="text-xs font-bold tracking-[-0.02em] text-text-primary tabular-nums">
          {clock}
        </span>
        <span className="text-[8px] text-text-muted">{period}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center gap-1 py-2 text-center">
      <div className="flex items-baseline gap-1.5">
        <span className="text-[28px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
          {clock}
        </span>
        <span className="text-xs font-medium text-text-secondary">{period}</span>
      </div>
      <span className="text-xs text-text-secondary">{fullDate}</span>
    </div>
  );
}

function CalendarWidget({ compact }: { compact?: boolean }) {
  const events = useCalendarStore((s) => s.events);
  const now = new Date();
  const dayShort = new Intl.DateTimeFormat('en-US', { weekday: 'short' })
    .format(now)
    .toUpperCase();
  const dayNum = now.getDate();

  const upcoming = useMemo(() => {
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    return events
      .filter((evt) => {
        const end = Date.parse(evt.endAt);
        return Number.isFinite(end) && end >= startOfToday;
      })
      .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt))
      .slice(0, 2);
  }, [events, now.getFullYear(), now.getMonth(), now.getDate()]);

  if (compact) {
    return (
      <div className="flex flex-col items-center justify-center leading-none">
        <span className="text-[8px] font-semibold text-accent-secondary">{dayShort}</span>
        <span className="text-sm font-bold text-text-primary tabular-nums">{dayNum}</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 py-1">
      <div className="flex shrink-0 flex-col items-center justify-center pr-3 border-r border-border-subtle">
        <span className="text-[10px] font-semibold tracking-[0.04em] text-accent-secondary">
          {dayShort}
        </span>
        <span className="text-[26px] leading-none font-bold text-text-primary tabular-nums">
          {dayNum}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {upcoming.length === 0 ? (
          <p className="text-[11px] text-text-muted">No events scheduled for today.</p>
        ) : (
          upcoming.map((evt, index) => {
            const start = new Date(evt.startAt);
            const timeText = evt.allDay
              ? 'All day'
              : new Intl.DateTimeFormat('en-US', {
                  hour: 'numeric',
                  minute: '2-digit',
                }).format(start);
            return (
              <div
                key={evt.id}
                className={cn(
                  'flex min-w-0 flex-col border-l-2 pl-2',
                  index === 0 ? 'border-accent-secondary' : 'border-info',
                )}
              >
                <span className="truncate text-[11px] font-semibold text-text-primary">
                  {evt.title}
                </span>
                <span className="text-[10px] text-text-muted tabular-nums">{timeText}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function NotesWidget({
  compact,
  interactive,
}: {
  compact?: boolean;
  interactive?: boolean;
}) {
  const notes = useNotesStore((s) => s.notes);
  const setSelectedNoteId = useNotesStore((s) => s.setSelectedNoteId);
  const navigate = useAppStore((s) => s.navigate);

  const latest = useMemo(() => {
    return (
      notes
        .filter((n) => !n.trashedAt && !n.archived)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null
    );
  }, [notes]);

  if (compact) {
    return (
      <div className="flex w-full flex-col gap-1 px-1">
        <span className="h-1 w-3/4 rounded-pill bg-warning" />
        <span className="h-1 w-full rounded-pill bg-border-strong" />
        <span className="h-1 w-2/3 rounded-pill bg-border-subtle" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-warning">
          <span>Quick note</span>
        </span>
        {interactive ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (latest) setSelectedNoteId(latest.id);
              navigate('notes');
            }}
            aria-label="Open Notes workspace"
            className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Pencil size={11} strokeWidth={2} aria-hidden="true" />
          </button>
        ) : (
          <Pencil size={11} strokeWidth={2} className="text-text-muted" aria-hidden="true" />
        )}
      </div>
      <p className="line-clamp-2 text-xs leading-snug font-semibold text-text-primary">
        {latest
          ? latest.title || latest.content.slice(0, 80) || 'Untitled note'
          : 'No notes yet. Open Notes to capture an idea.'}
      </p>
      <span className="text-[10px] text-text-muted">
        {latest ? formatRelativeTime(latest.updatedAt) : 'Synced with Notes'}
      </span>
    </div>
  );
}

function TasksWidget({
  compact,
  interactive,
}: {
  compact?: boolean;
  interactive?: boolean;
}) {
  const tasks = useTasksStore((s) => s.tasks);
  const toggleTaskCompletion = useTasksStore((s) => s.toggleTaskCompletion);

  const { items, done, total } = useMemo(() => {
    const now = new Date();
    const todayTasks = tasks.filter((t) => isSameLocalDay(t.dueAt, now));
    const source = todayTasks.length > 0 ? todayTasks : tasks;
    const completedCount = source.filter((t) => t.status === 'done').length;
    return {
      items: source.slice(0, 3),
      done: completedCount,
      total: source.length,
    };
  }, [tasks]);

  if (compact) {
    return (
      <div className="flex w-full flex-col gap-1 px-1">
        <div className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-[2px] bg-ready" />
          <span className="h-1 flex-1 rounded-pill bg-border-strong" />
        </div>
        <div className="flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-[2px] border border-border-strong" />
          <span className="h-1 flex-1 rounded-pill bg-border-subtle" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-text-primary">Today</span>
        <span className="font-semibold text-ready tabular-nums">
          {done} / {total}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-[11px] text-text-muted">No tasks due today.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((task) => {
            const isDone = task.status === 'done';
            return (
              <li key={task.id} className="flex min-w-0 items-center gap-2 text-[11px]">
                {interactive ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleTaskCompletion(task.id);
                    }}
                    aria-label={isDone ? `Mark ${task.title} incomplete` : `Complete ${task.title}`}
                    aria-pressed={isDone}
                    className={cn(
                      'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                      isDone
                        ? 'border-ready bg-ready text-text-on-accent'
                        : 'border-border-strong bg-transparent hover:border-ready',
                    )}
                  >
                    {isDone ? <Check size={9} strokeWidth={3} aria-hidden="true" /> : null}
                  </button>
                ) : (
                  <span
                    className={cn(
                      'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border',
                      isDone
                        ? 'border-ready bg-ready text-text-on-accent'
                        : 'border-border-strong',
                    )}
                  >
                    {isDone ? <Check size={9} strokeWidth={3} aria-hidden="true" /> : null}
                  </span>
                )}
                <span
                  className={cn(
                    'truncate',
                    isDone ? 'text-text-muted line-through' : 'text-text-primary',
                  )}
                >
                  {task.title}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function MusicPlayerWidget({
  compact,
  interactive,
}: {
  compact?: boolean;
  interactive?: boolean;
}) {
  // Strictly avoids subscribing to positionMs to prevent 4 Hz re-renders.
  const currentTrackId = usePlaybackStore((s) => s.queue?.currentTrackId ?? null);
  const currentTitle = usePlaybackStore((s) => s.queue?.currentSnapshotTitle ?? null);
  const currentArtist = usePlaybackStore((s) => s.queue?.currentSnapshotArtist ?? '');
  const audioState = usePlaybackStore((s) => s.audio.state);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const togglePlayPause = usePlaybackStore((s) => s.togglePlayPause);
  const previous = usePlaybackStore((s) => s.previous);
  const next = usePlaybackStore((s) => s.next);

  const hasTrack = Boolean(currentTrackId || currentTitle);
  const isPlaying = audioState === 'playing';

  if (compact) {
    return (
      <div className="flex items-center gap-1.5">
        <span className="h-5 w-5 rounded-[4px] border border-danger-border bg-danger-soft" />
        <span className="flex flex-col gap-0.5">
          <span className="h-1 w-6 rounded-pill bg-text-primary" />
          <span className="h-1 w-4 rounded-pill bg-text-muted" />
        </span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5 py-0.5">
      <MusicArtwork
        src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
        alt={currentTitle ? `${currentTitle} artwork` : ''}
        size="md"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="min-w-0 leading-tight">
          <div className="truncate text-xs font-semibold text-text-primary">
            {currentTitle ?? 'No track selected'}
          </div>
          <div className="truncate text-[10px] text-text-muted">
            {hasTrack ? currentArtist || 'Unknown artist' : 'Open Music to play'}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!interactive || !hasTrack}
            onClick={(e) => {
              e.stopPropagation();
              void previous();
            }}
            aria-label="Previous track"
            className="inline-flex h-6 w-6 items-center justify-center rounded-pill text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
          >
            <SkipBack size={12} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!interactive || !hasTrack}
            onClick={(e) => {
              e.stopPropagation();
              void togglePlayPause();
            }}
            aria-label={isPlaying ? 'Pause music' : 'Play music'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-pill bg-danger text-text-on-accent disabled:opacity-60"
          >
            {isPlaying ? (
              <Pause size={11} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Play size={11} strokeWidth={2.4} className="translate-x-[0.5px]" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={!interactive || !hasTrack}
            onClick={(e) => {
              e.stopPropagation();
              void next();
            }}
            aria-label="Next track"
            className="inline-flex h-6 w-6 items-center justify-center rounded-pill text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-50"
          >
            <SkipForward size={12} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function FocusTimerWidget({
  compact,
  interactive,
}: {
  compact?: boolean;
  interactive?: boolean;
}) {
  const timerState = useFocusStore((s) => s.timerState);
  const remainingSecs = useFocusStore((s) => s.remainingSecs);
  const plannedDurationSecs = useFocusStore((s) => s.plannedDurationSecs);
  const sessionTitle = useFocusStore((s) => s.sessionTitle);
  const start = useFocusStore((s) => s.start);
  const pause = useFocusStore((s) => s.pause);
  const resume = useFocusStore((s) => s.resume);
  const reset = useFocusStore((s) => s.reset);

  const progress =
    plannedDurationSecs > 0
      ? Math.max(0, Math.min(1, remainingSecs / plannedDurationSecs))
      : 0;
  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);
  const formatted = formatClockSeconds(remainingSecs);
  const isRunning = timerState === 'running';

  if (compact) {
    return (
      <div className="flex items-center justify-center text-[10px] font-bold text-accent-secondary tabular-nums">
        {formatted}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3 py-0.5">
      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center">
        <svg viewBox="0 0 48 48" className="h-12 w-12 -rotate-90" aria-hidden="true">
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke="var(--color-surface-elevated)"
            strokeWidth="3.5"
          />
          <circle
            cx="24"
            cy="24"
            r={radius}
            fill="none"
            stroke={timerState === 'paused' ? 'var(--color-status-warning)' : 'var(--color-accent-secondary)'}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
          />
        </svg>
        <span className="absolute text-[10px] font-bold text-text-primary tabular-nums">
          {formatted}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="min-w-0 leading-tight">
          <div className="truncate text-xs font-semibold text-text-primary">
            {sessionTitle || 'Deep focus'}
          </div>
          <div className="text-[10px] text-text-muted capitalize">
            {timerState === 'ready' ? 'Ready to start' : timerState}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!interactive}
            onClick={(e) => {
              e.stopPropagation();
              if (timerState === 'running') pause();
              else if (timerState === 'paused') resume();
              else start();
            }}
            aria-label={isRunning ? 'Pause focus timer' : 'Start focus timer'}
            className="inline-flex h-6 w-6 items-center justify-center rounded-pill bg-accent-secondary text-text-on-accent disabled:opacity-70"
          >
            {isRunning ? (
              <Pause size={11} strokeWidth={2.4} aria-hidden="true" />
            ) : (
              <Play size={11} strokeWidth={2.4} className="translate-x-[0.5px]" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            disabled={!interactive}
            onClick={(e) => {
              e.stopPropagation();
              reset();
            }}
            aria-label="Reset focus timer"
            className="inline-flex h-6 w-6 items-center justify-center rounded-pill text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-60"
          >
            <RotateCcw size={11} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

function HabitsWidget({
  compact,
  interactive,
}: {
  compact?: boolean;
  interactive?: boolean;
}) {
  const overview = useHabitsStore((s) => s.overview);
  const todayDate = useHabitsStore((s) => s.todayDate);
  const toggleHabitLog = useHabitsStore((s) => s.toggleHabitLog);

  const habits = overview?.habits ?? [];
  const topHabits = habits.slice(0, 3);
  const completedToday = overview?.summary.todayCompleted ?? 0;
  const dueToday = overview?.summary.todayTotal ?? topHabits.length;
  const bestStreak = habits.reduce((max, h) => Math.max(max, h.currentStreak), 0);

  if (compact) {
    return (
      <div className="flex w-full flex-col gap-1 px-1">
        <span className="h-1 w-4/5 rounded-pill bg-ready" />
        <span className="h-1 w-2/3 rounded-pill bg-border-strong" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-text-primary">
          <span>Daily habits</span>
          {bestStreak > 0 ? (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-warning tabular-nums">
              <Flame size={10} strokeWidth={2.2} aria-hidden="true" />
              {bestStreak}d
            </span>
          ) : null}
        </span>
        <span className="font-semibold text-ready tabular-nums">
          {completedToday} / {dueToday}
        </span>
      </div>
      {topHabits.length === 0 ? (
        <p className="text-[11px] text-text-muted">No habits tracked yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {topHabits.map((entry) => {
            const done = entry.completedToday;
            return (
              <li key={entry.habit.id} className="flex min-w-0 items-center gap-2 text-[11px]">
                {interactive ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void toggleHabitLog(entry.habit.id, todayDate);
                    }}
                    aria-label={
                      done ? `Undo ${entry.habit.name}` : `Complete ${entry.habit.name}`
                    }
                    aria-pressed={done}
                    className={cn(
                      'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring',
                      done
                        ? 'border-ready bg-ready text-text-on-accent'
                        : 'border-border-strong hover:border-ready',
                    )}
                  >
                    {done ? <Check size={9} strokeWidth={3} aria-hidden="true" /> : null}
                  </button>
                ) : (
                  <span
                    className={cn(
                      'inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[4px] border',
                      done
                        ? 'border-ready bg-ready text-text-on-accent'
                        : 'border-border-strong',
                    )}
                  >
                    {done ? <Check size={9} strokeWidth={3} aria-hidden="true" /> : null}
                  </span>
                )}
                <span
                  className={cn(
                    'truncate',
                    done ? 'text-text-muted line-through' : 'text-text-primary',
                  )}
                >
                  {entry.habit.name}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SystemMonitorWidget({
  behavior,
  compact,
  livePolling,
}: {
  behavior?: WidgetBehaviorSettings;
  compact?: boolean;
  livePolling?: boolean;
}) {
  const snapshot = useSystemStore((s) => s.snapshot);
  const refreshNow = useSystemStore((s) => s.refreshNow);

  const reducedInterval = Boolean(
    behavior?.ecoMode || behavior?.reducedRefreshActivity,
  );
  const intervalMs = reducedInterval ? 60_000 : 5_000;

  useEffect(() => {
    if (!livePolling) return;
    if (!snapshot) {
      void refreshNow({ includeHardware: false, includeApps: false });
    }
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void refreshNow({ includeHardware: false, includeApps: false });
      }
    }, intervalMs);
    return () => {
      window.clearInterval(id);
    };
  }, [livePolling, intervalMs, refreshNow, snapshot === null]);

  const rows = [
    {
      label: 'CPU',
      value: snapshot ? Math.round(snapshot.cpu.usagePercent) : null,
    },
    {
      label: 'Memory',
      value: snapshot ? Math.round(snapshot.memory.usagePercent) : null,
    },
    {
      label: 'GPU',
      value:
        snapshot && snapshot.gpu.available && snapshot.gpu.usagePercent !== null
          ? Math.round(snapshot.gpu.usagePercent)
          : null,
    },
    {
      label: 'Storage',
      value: snapshot ? Math.round(snapshot.storage.usagePercent) : null,
    },
  ];

  if (compact) {
    return (
      <div className="flex w-full flex-col gap-1 px-1">
        {rows.slice(0, 3).map((row) => (
          <div key={row.label} className="h-1 w-full overflow-hidden rounded-pill bg-surface-elevated">
            <div
              className="h-full rounded-pill bg-info"
              style={{ width: `${row.value ?? 0}%` }}
            />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5 py-0.5">
      {rows.map((row) => (
        <div key={row.label} className="flex items-center gap-2 text-[10px]">
          <span className="w-11 shrink-0 text-text-secondary">{row.label}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-pill bg-surface-elevated">
            <div
              className="h-full rounded-pill bg-info"
              style={{ width: `${row.value ?? 0}%` }}
            />
          </div>
          <span className="w-8 shrink-0 text-right font-semibold text-text-primary tabular-nums">
            {row.value === null ? 'N/A' : `${row.value}%`}
          </span>
        </div>
      ))}
      {reducedInterval ? (
        <span className="text-[9px] text-text-muted">Eco refresh (60s min interval)</span>
      ) : null}
    </div>
  );
}

function OrbitSingularityWidget({
  paused,
  ecoMode,
  compact,
  interactive,
}: {
  paused: boolean;
  ecoMode: boolean;
  compact?: boolean;
  interactive?: boolean;
}) {
  const singularity = useDesktopCustomizationStore((s) => s.singularity);
  const config = useMemo(
    () => ({
      ...singularity,
      ecoMode: singularity.ecoMode || ecoMode,
      pauseAnimation: singularity.pauseAnimation || paused,
    }),
    [singularity, ecoMode, paused],
  );
  const size = compact ? 36 : 86;

  return (
    <div className="flex items-center justify-center rounded-lg bg-bg/80 p-1">
      <SingularityCanvas
        config={config}
        width={size}
        height={compact ? 28 : 68}
        paused={paused}
        interactive={Boolean(interactive)}
      />
    </div>
  );
}

/**
 * Unified renderer for all 9 ORBIT live-data widgets.
 */
export function WidgetRenderer({
  widgetId,
  behavior,
  compact = false,
  interactive = false,
  livePolling = false,
}: WidgetRendererProps) {
  const paused = Boolean(behavior?.pauseAnimations || behavior?.ecoMode);
  const ecoMode = Boolean(behavior?.ecoMode);

  switch (widgetId) {
    case 'clock-date':
      return (
        <ClockDateWidget
          paused={paused}
          compact={compact}
          livePolling={livePolling}
        />
      );
    case 'calendar':
      return <CalendarWidget compact={compact} />;
    case 'notes':
      return <NotesWidget compact={compact} interactive={interactive} />;
    case 'tasks':
      return <TasksWidget compact={compact} interactive={interactive} />;
    case 'music-player':
      return <MusicPlayerWidget compact={compact} interactive={interactive} />;
    case 'focus-timer':
      return <FocusTimerWidget compact={compact} interactive={interactive} />;
    case 'habits':
      return <HabitsWidget compact={compact} interactive={interactive} />;
    case 'system-monitor':
      return (
        <SystemMonitorWidget
          behavior={behavior}
          compact={compact}
          livePolling={livePolling}
        />
      );
    case 'orbit-singularity':
      return (
        <OrbitSingularityWidget
          paused={paused}
          ecoMode={ecoMode}
          compact={compact}
          interactive={interactive}
        />
      );
  }
}
