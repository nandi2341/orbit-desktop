import { useState } from 'react';
import { ArrowUpRight, Pause, Play, RotateCcw, Timer } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { DASHBOARD_PREVIEW_FOCUS } from '../dashboardPreviewData.ts';

export function FocusTimerPanel() {
  const navigate = useAppStore((state) => state.navigate);
  // Pure presentational toggle — intentionally NO setInterval loop (Phase 2 preview).
  const [previewRunning, setPreviewRunning] = useState(false);

  const size = 96;
  const strokeWidth = 6;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Timer size={16} strokeWidth={1.85} className="shrink-0 text-accent-secondary" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Focus Timer</h3>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => navigate('focus')}
          aria-label="Open Focus workspace"
          title="Open Focus (Phase 6)"
          className="h-7 w-7"
        >
          <ArrowUpRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      <div className="flex flex-1 items-center justify-center gap-3 py-1">
        <div
          className="relative flex shrink-0 items-center justify-center"
          style={{ width: size, height: size }}
        >
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className="-rotate-90"
            role="img"
            aria-label={`Focus timer preview: ${DASHBOARD_PREVIEW_FOCUS.durationLabel}`}
          >
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-border-subtle)"
              strokeWidth={strokeWidth}
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="var(--color-accent-secondary)"
              strokeWidth={strokeWidth}
              strokeDasharray={circumference}
              strokeDashoffset={0}
              strokeLinecap="round"
            />
          </svg>
          <div className="absolute flex flex-col items-center justify-center text-center">
            <span className="text-[20px] leading-none font-bold tracking-[-0.02em] text-text-primary tabular-nums">
              {DASHBOARD_PREVIEW_FOCUS.durationLabel}
            </span>
            <span className="mt-1 text-[11px] text-text-secondary">
              {previewRunning ? 'Preview' : DASHBOARD_PREVIEW_FOCUS.modeLabel}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => setPreviewRunning((prev) => !prev)}
            aria-pressed={previewRunning}
            className="w-full"
          >
            {previewRunning ? (
              <>
                <Pause size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play size={13} strokeWidth={2.2} aria-hidden="true" />
                <span>Start</span>
              </>
            )}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setPreviewRunning(false)}
            className="w-full"
          >
            <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
            <span>Reset</span>
          </Button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-text-muted">
          Today:{' '}
          <strong className="font-semibold text-text-primary tabular-nums">
            {DASHBOARD_PREVIEW_FOCUS.todayTotalLabel}
          </strong>
        </span>
        <span className="text-[11px] text-text-muted">UI preview</span>
      </div>
    </Card>
  );
}
