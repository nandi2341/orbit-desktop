import { cn } from '../../utils/cn.ts';

export interface WidgetToggleRowProps {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  note?: string;
}

export function WidgetToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled = false,
  note,
}: WidgetToggleRowProps) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0',
        disabled && 'opacity-70',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor={id}
            className={cn(
              'text-sm font-medium',
              disabled ? 'text-text-muted' : 'text-text-primary',
            )}
          >
            {label}
          </label>
          {note ? (
            <span className="rounded-sm border border-border bg-bg px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
              {note}
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-text-muted">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-pill border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed',
          checked
            ? 'border-accent bg-accent'
            : 'border-border-strong bg-surface-elevated',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'inline-block h-3.5 w-3.5 rounded-pill transition-transform duration-[var(--duration-fast)]',
            checked
              ? 'translate-x-[18px] bg-text-on-accent'
              : 'translate-x-[2px] bg-text-primary',
          )}
        />
      </button>
    </div>
  );
}
