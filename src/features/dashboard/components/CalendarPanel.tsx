import { useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { cn } from '../../../utils/cn.ts';
import {
  DASHBOARD_PREVIEW_EVENTS,
  DASHBOARD_PREVIEW_MONTH_LABEL,
  DASHBOARD_PREVIEW_WEEK,
  type PreviewEventTone,
} from '../dashboardPreviewData.ts';

const EVENT_TONE_CLASSES: Record<PreviewEventTone, { bar: string; text: string }> = {
  accent: { bar: 'bg-accent', text: 'text-accent' },
  secondary: { bar: 'bg-accent-secondary', text: 'text-accent-secondary' },
  ready: { bar: 'bg-ready', text: 'text-ready' },
};

export function CalendarPanel() {
  const navigate = useAppStore((state) => state.navigate);
  const defaultDay =
    DASHBOARD_PREVIEW_WEEK.find((day) => day.isDefaultSelected)?.key ??
    DASHBOARD_PREVIEW_WEEK[0]?.key ??
    '';
  const [selectedDayKey, setSelectedDayKey] = useState<string>(defaultDay);

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3.5">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate('calendar')}
          className="flex min-w-0 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          title="Open Calendar"
        >
          <CalendarIcon size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Calendar</h3>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <span className="mr-1 text-xs font-medium text-text-secondary whitespace-nowrap">
            {DASHBOARD_PREVIEW_MONTH_LABEL}
          </span>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Previous week (available in Calendar phase)"
            title="Week navigation — placeholder (Phase 4)"
            className="h-6 w-6"
          >
            <ChevronLeft size={14} strokeWidth={1.9} aria-hidden="true" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Next week (available in Calendar phase)"
            title="Week navigation — placeholder (Phase 4)"
            className="h-6 w-6"
          >
            <ChevronRight size={14} strokeWidth={1.9} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* 7-day strip (local UI selection highlight only) */}
      <div
        role="group"
        aria-label="Preview week strip"
        className="grid grid-cols-7 gap-1 border-b border-border-subtle pb-3"
      >
        {DASHBOARD_PREVIEW_WEEK.map((day) => {
          const isSelected = day.key === selectedDayKey;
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
                  : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <span
                className={cn(
                  'text-[10px] font-medium',
                  isSelected ? 'text-text-on-accent/80' : 'text-text-muted',
                )}
              >
                {day.weekday}
              </span>
              <span className="text-xs font-semibold tabular-nums">{day.dayNumber}</span>
            </button>
          );
        })}
      </div>

      {/* Preview schedule timeline */}
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Upcoming preview events">
        {DASHBOARD_PREVIEW_EVENTS.map((event) => {
          const tone = EVENT_TONE_CLASSES[event.tone];
          return (
            <li key={event.id}>
              <button
                type="button"
                onClick={() => navigate('calendar')}
                className="flex w-full items-center gap-3 rounded-md border border-transparent px-2 py-1.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <span className="w-10 shrink-0 text-xs font-medium text-text-muted tabular-nums">
                  {event.time}
                </span>
                <span
                  className={cn('h-4 w-0.5 shrink-0 rounded-pill', tone.bar)}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary">
                  {event.title}
                </span>
                <span className={cn('shrink-0 text-[11px] font-medium', tone.text)}>
                  {event.category}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
