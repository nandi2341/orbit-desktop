import { useId, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Link2,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useFocusStore } from '../../../stores/focusStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import {
  DEFAULT_FOCUS_SESSION_TITLE,
  FOCUS_PRESET_MINUTES,
  MAX_CUSTOM_FOCUS_MINUTES,
  MIN_CUSTOM_FOCUS_MINUTES,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { formatClockSeconds, getFocusStatusMeta } from '../focusHelpers.ts';

const RING_SIZE = 248;
const RING_STROKE = 6;
const RING_CENTER = RING_SIZE / 2;
const RING_RADIUS = 108;
const TICK_COUNT = 60;
const TICK_INNER = 94;
const TICK_OUTER_MINOR = 98;
const TICK_OUTER_MAJOR = 101;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function FocusTimerCard() {
  const timerState = useFocusStore((s) => s.timerState);
  const presetMinutes = useFocusStore((s) => s.presetMinutes);
  const isCustomDuration = useFocusStore((s) => s.isCustomDuration);
  const plannedDurationSecs = useFocusStore((s) => s.plannedDurationSecs);
  const remainingSecs = useFocusStore((s) => s.remainingSecs);
  const elapsedSecs = useFocusStore((s) => s.elapsedSecs);
  const sessionTitle = useFocusStore((s) => s.sessionTitle);
  const linkedTaskId = useFocusStore((s) => s.linkedTaskId);
  const lastCompletedMessage = useFocusStore((s) => s.lastCompletedMessage);
  const lastError = useFocusStore((s) => s.lastError);

  const selectPreset = useFocusStore((s) => s.selectPreset);
  const setCustomDuration = useFocusStore((s) => s.setCustomDuration);
  const setSessionTitle = useFocusStore((s) => s.setSessionTitle);
  const setLinkedTaskId = useFocusStore((s) => s.setLinkedTaskId);
  const start = useFocusStore((s) => s.start);
  const pause = useFocusStore((s) => s.pause);
  const resume = useFocusStore((s) => s.resume);
  const reset = useFocusStore((s) => s.reset);
  const dismissCompletionNotice = useFocusStore((s) => s.dismissCompletionNotice);
  const clearError = useFocusStore((s) => s.clearError);

  const tasks = useTasksStore((s) => s.tasks);
  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'done'),
    [tasks],
  );

  const [customOpen, setCustomOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState(() =>
    String(Math.round(plannedDurationSecs / 60)),
  );
  const gradientId = useId();
  const titleInputId = useId();
  const taskSelectId = useId();
  const customInputId = useId();

  const statusMeta = getFocusStatusMeta(timerState);
  const progressRatio =
    plannedDurationSecs > 0
      ? Math.max(0, Math.min(1, remainingSecs / plannedDurationSecs))
      : 0;
  // Show full ring when ready or completed; drain smoothly while running/paused.
  const displayedRatio =
    timerState === 'ready' || timerState === 'completed' ? 1 : progressRatio;
  const dashOffset = RING_CIRCUMFERENCE * (1 - displayedRatio);

  // Arc head indicator position (starts at 12 o'clock and sweeps clockwise).
  const headAngleRad = (displayedRatio * 360 - 90) * (Math.PI / 180);
  const headX = RING_CENTER + RING_RADIUS * Math.cos(headAngleRad);
  const headY = RING_CENTER + RING_RADIUS * Math.sin(headAngleRad);

  const ringStroke =
    timerState === 'paused'
      ? 'var(--color-status-warning)'
      : timerState === 'completed'
        ? 'var(--color-status-ready)'
        : `url(#${gradientId})`;

  const headFill =
    timerState === 'paused'
      ? 'var(--color-status-warning)'
      : timerState === 'completed'
        ? 'var(--color-status-ready)'
        : 'var(--color-text-primary)';

  const ticks = useMemo(
    () =>
      Array.from({ length: TICK_COUNT }, (_, idx) => {
        const angle = (idx / TICK_COUNT) * 2 * Math.PI - Math.PI / 2;
        const isMajor = idx % 5 === 0;
        const outerR = isMajor ? TICK_OUTER_MAJOR : TICK_OUTER_MINOR;
        return {
          idx,
          isMajor,
          x1: RING_CENTER + TICK_INNER * Math.cos(angle),
          y1: RING_CENTER + TICK_INNER * Math.sin(angle),
          x2: RING_CENTER + outerR * Math.cos(angle),
          y2: RING_CENTER + outerR * Math.sin(angle),
        };
      }),
    [],
  );

  function handleCustomSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = Number(customDraft);
    const ok = setCustomDuration(parsed);
    if (ok) {
      setCustomOpen(false);
    }
  }

  function handlePrimaryAction() {
    if (timerState === 'running') {
      pause();
    } else if (timerState === 'paused') {
      resume();
    } else {
      start();
    }
  }

  const primaryLabel =
    timerState === 'running'
      ? 'Pause'
      : timerState === 'paused'
        ? 'Resume'
        : 'Start focus';

  return (
    <Card
      variant="default"
      padding="lg"
      className="flex min-w-0 flex-col gap-5"
    >
      {/* Header row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Timer
            size={16}
            strokeWidth={1.85}
            className="shrink-0 text-accent"
            aria-hidden="true"
          />
          <h2 className="truncate text-[15px] font-semibold text-text-primary">
            Focus Timer
          </h2>
        </div>

        <span className="text-xs font-medium text-text-muted tabular-nums">
          {Math.round(plannedDurationSecs / 60)} min session
        </span>
      </div>

      {/* Preset selector */}
      <div className="flex flex-col items-center gap-2.5">
        <div
          role="group"
          aria-label="Focus duration presets"
          className="inline-flex flex-wrap items-center justify-center gap-1 rounded-md border border-border-subtle bg-bg/70 p-1"
        >
          {FOCUS_PRESET_MINUTES.map((minutes) => {
            const isActive = !isCustomDuration && presetMinutes === minutes;
            return (
              <button
                key={minutes}
                type="button"
                aria-pressed={isActive}
                onClick={() => {
                  setCustomOpen(false);
                  selectPreset(minutes);
                }}
                className={cn(
                  'min-h-[34px] rounded-sm border px-3.5 text-xs font-medium tabular-nums transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  isActive
                    ? 'border-accent-border bg-accent-soft text-text-primary'
                    : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {minutes} min
              </button>
            );
          })}

          <button
            type="button"
            aria-pressed={isCustomDuration || customOpen}
            aria-expanded={customOpen}
            onClick={() => {
              setCustomDraft(String(Math.round(plannedDurationSecs / 60)));
              setCustomOpen((prev) => !prev);
            }}
            className={cn(
              'inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border px-3.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
              isCustomDuration || customOpen
                ? 'border-accent-border bg-accent-soft text-text-primary'
                : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
            )}
          >
            <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
            <span>
              {isCustomDuration
                ? `${Math.round(plannedDurationSecs / 60)} min`
                : 'Custom'}
            </span>
          </button>
        </div>

        {customOpen ? (
          <form
            onSubmit={handleCustomSubmit}
            className="flex flex-wrap items-center justify-center gap-2 rounded-md border border-border-subtle bg-bg/60 px-3 py-2"
          >
            <label
              htmlFor={customInputId}
              className="text-xs font-medium text-text-secondary"
            >
              Minutes ({MIN_CUSTOM_FOCUS_MINUTES} to {MAX_CUSTOM_FOCUS_MINUTES})
            </label>
            <input
              id={customInputId}
              type="number"
              min={MIN_CUSTOM_FOCUS_MINUTES}
              max={MAX_CUSTOM_FOCUS_MINUTES}
              step={1}
              value={customDraft}
              onChange={(event) => setCustomDraft(event.target.value)}
              className="h-8 w-20 rounded-sm border border-border bg-surface px-2 text-xs text-text-primary tabular-nums focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Button type="submit" variant="primary" size="sm" className="h-8">
              Apply
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8"
              onClick={() => setCustomOpen(false)}
            >
              Cancel
            </Button>
          </form>
        ) : null}
      </div>

      {/* Circular SVG Ring Timer */}
      <div className="flex flex-col items-center justify-center gap-5 py-2">
        <div
          className="relative flex items-center justify-center"
          style={{ width: RING_SIZE, height: RING_SIZE }}
        >
          <svg
            width={RING_SIZE}
            height={RING_SIZE}
            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            role="img"
            aria-label={`Focus timer ${statusMeta.label}: ${formatClockSeconds(remainingSecs)} remaining`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="var(--color-accent)" />
                <stop offset="100%" stopColor="var(--color-accent-secondary)" />
              </linearGradient>
            </defs>

            {/* Outer subtle frame */}
            <circle
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS + 8}
              fill="none"
              stroke="var(--color-border-subtle)"
              strokeWidth={1}
            />

            {/* Background track */}
            <circle
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS}
              fill="none"
              stroke="var(--color-surface-elevated)"
              strokeWidth={RING_STROKE}
            />

            {/* Inner tick marks */}
            <g aria-hidden="true">
              {ticks.map((tick) => (
                <line
                  key={tick.idx}
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke={
                    tick.isMajor
                      ? 'var(--color-border-strong)'
                      : 'var(--color-border-subtle)'
                  }
                  strokeWidth={tick.isMajor ? 1.5 : 1}
                  strokeLinecap="round"
                />
              ))}
            </g>

            {/* Active progress arc (starts at 12 o'clock) */}
            <circle
              cx={RING_CENTER}
              cy={RING_CENTER}
              r={RING_RADIUS}
              fill="none"
              stroke={ringStroke}
              strokeWidth={RING_STROKE}
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}
            />

            {/* Arc head dot */}
            {displayedRatio > 0 ? (
              <circle
                cx={headX}
                cy={headY}
                r={5}
                fill={headFill}
                stroke="var(--color-surface)"
                strokeWidth={2}
              />
            ) : null}
          </svg>

          {/* Center readout */}
          <div className="pointer-events-none absolute flex flex-col items-center justify-center text-center">
            <span
              className={cn(
                'mb-1.5 inline-flex items-center gap-1.5 text-sm font-medium',
                statusMeta.textClass,
              )}
            >
              <span
                aria-hidden="true"
                className={cn('h-2 w-2 rounded-pill', statusMeta.dotClass)}
              />
              <span>{statusMeta.label}</span>
            </span>

            <span className="text-[48px] leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
              {formatClockSeconds(remainingSecs)}
            </span>

            <span className="mt-2 text-xs text-text-secondary tabular-nums">
              {formatClockSeconds(elapsedSecs)} elapsed
            </span>
          </div>
        </div>

        {/* Action controls */}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Button
            type="button"
            variant="primary"
            size="md"
            onClick={handlePrimaryAction}
            className="min-w-[144px]"
          >
            {timerState === 'running' ? (
              <Pause size={15} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Play size={15} strokeWidth={2.2} aria-hidden="true" />
            )}
            <span>{primaryLabel}</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={reset}
          >
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" />
            <span>Reset</span>
          </Button>
        </div>
      </div>

      {/* Completion notice or error */}
      {lastCompletedMessage ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-md border border-ready-border bg-ready-soft px-3 py-2 text-xs text-ready"
        >
          <span className="flex min-w-0 items-center gap-2">
            <Check size={14} strokeWidth={2.2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{lastCompletedMessage}</span>
          </span>
          <button
            type="button"
            onClick={dismissCompletionNotice}
            aria-label="Dismiss completion message"
            className="shrink-0 rounded-sm p-1 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {lastError ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{lastError}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error message"
            className="shrink-0 rounded-sm p-1 hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Session title & Linked task row */}
      <div className="grid grid-cols-1 gap-3 border-t border-border-subtle pt-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label
            htmlFor={titleInputId}
            className="text-xs font-medium text-text-secondary"
          >
            Session title
          </label>
          <div className="relative flex items-center">
            <input
              id={titleInputId}
              type="text"
              value={sessionTitle}
              maxLength={200}
              onChange={(event) => setSessionTitle(event.target.value)}
              placeholder={DEFAULT_FOCUS_SESSION_TITLE}
              className="h-10 w-full rounded-md border border-border bg-bg/70 pr-9 pl-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            <Pencil
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute right-3 text-text-muted"
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1.5">
          <label
            htmlFor={taskSelectId}
            className="text-xs font-medium text-text-secondary"
          >
            Linked task
          </label>
          <div className="relative flex items-center">
            <Link2
              size={14}
              strokeWidth={1.75}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 text-text-muted"
            />
            <select
              id={taskSelectId}
              value={linkedTaskId ?? ''}
              onChange={(event) => setLinkedTaskId(event.target.value || null)}
              className="h-10 w-full appearance-none rounded-md border border-border bg-bg/70 pr-3 pl-9 text-sm text-text-primary focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            >
              <option value="">Link a task (optional)</option>
              {activeTasks.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.title}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>
    </Card>
  );
}
