import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import {
  ALL_WEEKDAYS,
  HABIT_COLOR_TOKENS,
  type CreateHabitInput,
  type HabitColorToken,
  type HabitRecord,
  type UpdateHabitInput,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  HABIT_COLOR_META,
  HABIT_ICON_OPTIONS,
  WEEKDAY_OPTIONS,
} from '../habitsHelpers.ts';

export interface HabitFormModalProps {
  open: boolean;
  editingHabit: HabitRecord | null;
  onClose: () => void;
  onCreate: (input: CreateHabitInput) => Promise<boolean>;
  onUpdate: (id: string, input: UpdateHabitInput) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}

export function HabitFormModal({
  open,
  editingHabit,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: HabitFormModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState<string>('book-open');
  const [colorToken, setColorToken] = useState<HabitColorToken>('blue');
  const [scheduleDays, setScheduleDays] = useState<number[]>([...ALL_WEEKDAYS]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const nameInputRef = useRef<HTMLInputElement>(null);
  const nameId = useId();
  const descId = useId();

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (editingHabit) {
      setName(editingHabit.name);
      setDescription(editingHabit.description);
      setIcon(editingHabit.icon);
      setColorToken(editingHabit.colorToken);
      setScheduleDays([...editingHabit.scheduleDays]);
    } else {
      setName('');
      setDescription('');
      setIcon('book-open');
      setColorToken('blue');
      setScheduleDays([...ALL_WEEKDAYS]);
    }
    setFormError(null);
    setSubmitting(false);
    setConfirmingDelete(false);

    nameInputRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, editingHabit, onClose]);

  if (!open) return null;

  const isEveryDay = scheduleDays.length === 7;

  function toggleWeekday(day: number) {
    setFormError(null);
    setScheduleDays((prev) => {
      if (prev.includes(day)) {
        return prev.filter((d) => d !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Enter a habit name.');
      nameInputRef.current?.focus();
      return;
    }
    if (scheduleDays.length === 0) {
      setFormError('Select at least one day for this habit.');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    const ok = editingHabit
      ? await onUpdate(editingHabit.id, {
          name: trimmedName,
          description: description.trim(),
          icon,
          colorToken,
          scheduleDays,
        })
      : await onCreate({
          name: trimmedName,
          description: description.trim(),
          icon,
          colorToken,
          scheduleDays,
        });

    setSubmitting(false);
    if (ok) {
      onClose();
    } else {
      setFormError('Could not save habit. Please try again.');
    }
  }

  async function handleDelete() {
    if (!editingHabit) return;
    setSubmitting(true);
    const ok = await onDelete(editingHabit.id);
    setSubmitting(false);
    if (ok) {
      onClose();
    } else {
      setFormError('Could not delete habit. Please try again.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/85 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={editingHabit ? 'Edit habit' : 'Add habit'}
        className="flex max-h-[88vh] w-full max-w-[500px] flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-elevated"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <h2 className="text-base font-semibold text-text-primary">
            {editingHabit ? 'Edit habit' : 'Add habit'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close habit modal"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* Name */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={nameId} className="text-xs font-medium text-text-secondary">
              Habit name
            </label>
            <input
              ref={nameInputRef}
              id={nameId}
              type="text"
              maxLength={120}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (formError) setFormError(null);
              }}
              placeholder="Read for 20 minutes"
              className="h-10 rounded-md border border-border bg-bg/70 px-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
          </div>

          {/* Description */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor={descId} className="text-xs font-medium text-text-secondary">
              Short description (optional)
            </label>
            <input
              id={descId}
              type="text"
              maxLength={300}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Complete one focused block before noon"
              className="h-10 rounded-md border border-border bg-bg/70 px-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
          </div>

          {/* Icon picker */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-secondary">Icon</span>
            <div role="group" aria-label="Habit icon" className="grid grid-cols-4 gap-2 sm:grid-cols-8">
              {HABIT_ICON_OPTIONS.map(({ key, label, Icon }) => {
                const selected = icon === key;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={selected}
                    aria-label={label}
                    title={label}
                    onClick={() => setIcon(key)}
                    className={cn(
                      'inline-flex h-10 items-center justify-center rounded-md border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      selected
                        ? 'border-accent-border bg-accent-soft text-accent'
                        : 'border-border-subtle bg-bg/50 text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Icon size={17} strokeWidth={1.85} aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color picker */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-text-secondary">Accent color</span>
            <div role="group" aria-label="Habit accent color" className="flex flex-wrap items-center gap-2">
              {HABIT_COLOR_TOKENS.map((token) => {
                const meta = HABIT_COLOR_META[token];
                const selected = colorToken === token;
                return (
                  <button
                    key={token}
                    type="button"
                    aria-pressed={selected}
                    aria-label={meta.label}
                    title={meta.label}
                    onClick={() => setColorToken(token)}
                    className={cn(
                      'inline-flex h-8 w-8 items-center justify-center rounded-pill border-2 transition-transform duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      meta.swatchClass,
                      selected ? 'border-text-primary scale-105' : 'border-transparent opacity-80 hover:opacity-100',
                    )}
                  >
                    {selected ? (
                      <Check size={14} strokeWidth={2.5} className="text-text-on-accent" aria-hidden="true" />
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Schedule picker */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-secondary">Schedule</span>
              <button
                type="button"
                aria-pressed={isEveryDay}
                onClick={() => {
                  setFormError(null);
                  setScheduleDays([...ALL_WEEKDAYS]);
                }}
                className={cn(
                  'rounded-sm border px-2 py-0.5 text-[11px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
                  isEveryDay
                    ? 'border-accent-border bg-accent-soft text-accent'
                    : 'border-border-subtle bg-bg/50 text-text-secondary hover:text-text-primary',
                )}
              >
                Every day
              </button>
            </div>

            <div role="group" aria-label="Schedule days" className="grid grid-cols-7 gap-1.5">
              {WEEKDAY_OPTIONS.map((day) => {
                const selected = scheduleDays.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => toggleWeekday(day.id)}
                    className={cn(
                      'h-9 rounded-md border text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      selected
                        ? 'border-accent-border bg-accent-soft text-text-primary'
                        : 'border-border-subtle bg-bg/50 text-text-muted hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </div>

          {formError ? (
            <p role="alert" className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
              {formError}
            </p>
          ) : null}

          {/* Footer actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3">
            <div>
              {editingHabit ? (
                confirmingDelete ? (
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={submitting}
                      onClick={() => {
                        void handleDelete();
                      }}
                      className="border-danger-border bg-danger-soft text-danger hover:bg-danger-soft"
                    >
                      Confirm delete
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={submitting}
                      onClick={() => setConfirmingDelete(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={submitting}
                    onClick={() => setConfirmingDelete(true)}
                    className="text-danger hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                    <span>Delete</span>
                  </Button>
                )
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={submitting}
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={submitting}
              >
                {editingHabit ? 'Save changes' : 'Create habit'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
