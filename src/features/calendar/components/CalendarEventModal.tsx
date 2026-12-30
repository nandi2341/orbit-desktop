import { useEffect, useState, type FormEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type {
  CalendarEvent,
  CalendarEventCategory,
  CreateCalendarEventInput,
  EntityId,
  RecurrenceFrequency,
  RecurrenceRule,
  UpdateCalendarEventInput,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { toLocalDateTimeParts } from '../../tasks/tasksHelpers.ts';
import {
  CALENDAR_CATEGORIES,
  runCalendarEventSave,
  validateCalendarEventDraft,
} from '../calendarHelpers.ts';

interface CalendarEventModalProps {
  open: boolean;
  editingEvent: CalendarEvent | null;
  defaultDateKey: string;
  onClose: () => void;
  onCreate: (input: CreateCalendarEventInput) => Promise<boolean>;
  onUpdate: (id: EntityId, input: UpdateCalendarEventInput) => Promise<boolean>;
  getLatestError?: () => string | null;
  onRequestDelete: (event: CalendarEvent) => void;
}

export function CalendarEventModal({
  open,
  editingEvent,
  defaultDateKey,
  onClose,
  onCreate,
  onUpdate,
  getLatestError,
  onRequestDelete,
}: CalendarEventModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<CalendarEventCategory>('work');
  const [startDate, setStartDate] = useState(defaultDateKey);
  const [startTime, setStartTime] = useState('09:30');
  const [endDate, setEndDate] = useState(defaultDateKey);
  const [endTime, setEndTime] = useState('10:30');
  const [allDay, setAllDay] = useState(false);
  const [location, setLocation] = useState('');
  const [label, setLabel] = useState('');
  const [recurrenceFrequency, setRecurrenceFrequency] = useState<RecurrenceFrequency | 'none'>(
    'none',
  );
  const [recurrenceInterval, setRecurrenceInterval] = useState('1');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setSubmitError(null);
    setSubmitting(false);

    if (editingEvent) {
      const startParts = toLocalDateTimeParts(editingEvent.startAt);
      const endParts = toLocalDateTimeParts(editingEvent.endAt);
      setTitle(editingEvent.title);
      setDescription(editingEvent.description);
      setCategory(editingEvent.category);
      setStartDate(startParts.date);
      setStartTime(startParts.time || '09:30');
      setEndDate(endParts.date);
      setEndTime(endParts.time || '10:30');
      setAllDay(editingEvent.allDay);
      setLocation(editingEvent.location ?? '');
      setLabel(editingEvent.label ?? '');
      setRecurrenceFrequency(editingEvent.recurrence?.frequency ?? 'none');
      setRecurrenceInterval(String(editingEvent.recurrence?.interval ?? 1));
    } else {
      setTitle('');
      setDescription('');
      setCategory('work');
      setStartDate(defaultDateKey);
      setStartTime('09:30');
      setEndDate(defaultDateKey);
      setEndTime('10:30');
      setAllDay(false);
      setLocation('');
      setLabel('');
      setRecurrenceFrequency('none');
      setRecurrenceInterval('1');
    }
  }, [open, editingEvent, defaultDateKey]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const validation = validateCalendarEventDraft({
      title,
      startDate,
      startTime,
      endDate,
      endTime,
      allDay,
      recurrenceFrequency,
      recurrenceInterval,
    });

    if (!validation.valid || !validation.startAt || !validation.endAt) {
      setFieldErrors(validation.fieldErrors);
      return;
    }

    const recurrence: RecurrenceRule | null =
      recurrenceFrequency === 'none'
        ? null
        : {
            frequency: recurrenceFrequency,
            interval: Number(recurrenceInterval),
            until: editingEvent?.recurrence?.until ?? null,
            count: editingEvent?.recurrence?.count ?? null,
          };

    const payload = {
      title: title.trim(),
      description: description.trim(),
      startAt: validation.startAt,
      endAt: validation.endAt,
      allDay,
      location: location.trim() || null,
      label: label.trim() || null,
      category,
      recurrence,
    };

    setSubmitError(null);
    setSubmitting(true);
    try {
      const outcome = await runCalendarEventSave(
        () => (editingEvent ? onUpdate(editingEvent.id, payload) : onCreate(payload)),
        getLatestError,
      );
      if (outcome.shouldClose) {
        onClose();
      } else {
        setSubmitError(outcome.errorMessage);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="calendar-event-modal-title"
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/75 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border-strong bg-surface-elevated shadow-elevated">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <h3 id="calendar-event-modal-title" className="text-sm font-semibold text-text-primary">
            {editingEvent ? 'Edit event' : 'Add event'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event dialog"
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {submitError ? (
            <p
              role="alert"
              className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              {submitError}
            </p>
          ) : null}

          {/* Title */}
          <div className="space-y-1.5">
            <label htmlFor="event-title-input" className="text-xs font-medium text-text-secondary">
              Title <span className="text-danger">*</span>
            </label>
            <input
              id="event-title-input"
              type="text"
              value={title}
              autoFocus
              onChange={(event) => {
                setTitle(event.target.value);
                if (fieldErrors.title) setFieldErrors((prev) => ({ ...prev, title: undefined }));
              }}
              placeholder="e.g. Architecture Review"
              className="h-9 w-full rounded-md border border-border-subtle bg-bg px-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            {fieldErrors.title ? (
              <p role="alert" className="text-xs text-danger">
                {fieldErrors.title}
              </p>
            ) : null}
          </div>

          {/* Category pills */}
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-text-secondary">Category</span>
            <div role="radiogroup" aria-label="Event category" className="flex flex-wrap gap-1.5">
              {CALENDAR_CATEGORIES.map((item) => {
                const active = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setCategory(item.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                      active
                        ? item.pillClass
                        : 'border-border-subtle bg-bg text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <span className={cn('h-2 w-2 rounded-pill', item.dotClass)} aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* All day toggle */}
          <label className="flex w-fit cursor-pointer items-center gap-2 text-xs font-medium text-text-secondary">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(event) => setAllDay(event.target.checked)}
              className="h-3.5 w-3.5 rounded-sm accent-accent"
            />
            <span>All-day event</span>
          </label>

          {/* Start / End date & time */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="event-start-date" className="text-xs font-medium text-text-secondary">
                Start date <span className="text-danger">*</span>
              </label>
              <input
                id="event-start-date"
                type="date"
                value={startDate}
                onChange={(event) => {
                  const next = event.target.value;
                  setStartDate(next);
                  if (!endDate || endDate < next) setEndDate(next);
                  if (fieldErrors.startDate || fieldErrors.endDate) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      startDate: undefined,
                      endDate: undefined,
                    }));
                  }
                }}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              />
            </div>

            {!allDay ? (
              <div className="space-y-1">
                <label htmlFor="event-start-time" className="text-xs font-medium text-text-secondary">
                  Start time
                </label>
                <input
                  id="event-start-time"
                  type="time"
                  value={startTime}
                  onChange={(event) => {
                    setStartTime(event.target.value);
                    if (fieldErrors.startDate || fieldErrors.endDate) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        startDate: undefined,
                        endDate: undefined,
                      }));
                    }
                  }}
                  className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
                />
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor="event-end-date" className="text-xs font-medium text-text-secondary">
                End date <span className="text-danger">*</span>
              </label>
              <input
                id="event-end-date"
                type="date"
                value={endDate}
                onChange={(event) => {
                  setEndDate(event.target.value);
                  if (fieldErrors.endDate) {
                    setFieldErrors((prev) => ({ ...prev, endDate: undefined }));
                  }
                }}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              />
            </div>

            {!allDay ? (
              <div className="space-y-1">
                <label htmlFor="event-end-time" className="text-xs font-medium text-text-secondary">
                  End time
                </label>
                <input
                  id="event-end-time"
                  type="time"
                  value={endTime}
                  onChange={(event) => {
                    setEndTime(event.target.value);
                    if (fieldErrors.endDate) {
                      setFieldErrors((prev) => ({ ...prev, endDate: undefined }));
                    }
                  }}
                  className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
                />
              </div>
            ) : null}
          </div>

          {fieldErrors.startDate ? (
            <p role="alert" className="-mt-2 text-xs text-danger">
              {fieldErrors.startDate}
            </p>
          ) : null}
          {fieldErrors.endDate ? (
            <p role="alert" className="-mt-2 text-xs text-danger">
              {fieldErrors.endDate}
            </p>
          ) : null}

          {/* Location & Label */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="event-location-input" className="text-xs font-medium text-text-secondary">
                Location
              </label>
              <input
                id="event-location-input"
                type="text"
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder="e.g. Studio 2"
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="event-label-input" className="text-xs font-medium text-text-secondary">
                Workspace / Label
              </label>
              <input
                id="event-label-input"
                type="text"
                value={label}
                onChange={(event) => setLabel(event.target.value)}
                placeholder="e.g. ORBIT, University"
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-none"
              />
            </div>
          </div>

          {/* Recurrence */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="event-repeat-select" className="text-xs font-medium text-text-secondary">
                Repeat
              </label>
              <select
                id="event-repeat-select"
                value={recurrenceFrequency}
                onChange={(event) =>
                  setRecurrenceFrequency(event.target.value as RecurrenceFrequency | 'none')
                }
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              >
                <option value="none">Does not repeat</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            {recurrenceFrequency !== 'none' ? (
              <div className="space-y-1">
                <label
                  htmlFor="event-repeat-interval"
                  className="text-xs font-medium text-text-secondary"
                >
                  Interval
                </label>
                <input
                  id="event-repeat-interval"
                  type="number"
                  min={1}
                  step={1}
                  value={recurrenceInterval}
                  onChange={(event) => {
                    setRecurrenceInterval(event.target.value);
                    if (fieldErrors.recurrenceInterval) {
                      setFieldErrors((prev) => ({ ...prev, recurrenceInterval: undefined }));
                    }
                  }}
                  className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
                />
                {fieldErrors.recurrenceInterval ? (
                  <p role="alert" className="text-xs text-danger">
                    {fieldErrors.recurrenceInterval}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label htmlFor="event-desc-input" className="text-xs font-medium text-text-secondary">
              Description
            </label>
            <textarea
              id="event-desc-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={2}
              placeholder="Optional agenda or meeting notes…"
              className="w-full resize-y rounded-md border border-border-subtle bg-bg px-3 py-2 text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-none"
            />
          </div>

          {/* Footer actions */}
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border-subtle pt-3.5">
            {editingEvent ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onRequestDelete(editingEvent)}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Delete</span>
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                {editingEvent ? 'Save changes' : 'Create event'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
