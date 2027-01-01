import { cn } from '../../../utils/cn.ts';

export interface ThemeToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

/**
 * Accessible switch control consuming semantic tokens only.
 */
export function ThemeToggleSwitch({
  id,
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: ThemeToggleSwitchProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-0.5">
        <label htmlFor={id} className="text-sm font-medium text-text-primary">
          {label}
        </label>
        {description ? (
          <p className="text-xs leading-normal text-text-muted">{description}</p>
        ) : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-pill border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-50',
          checked
            ? 'border-accent-border bg-accent'
            : 'border-border-strong bg-surface-elevated',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none inline-block h-4 w-4 rounded-pill transition-transform duration-[var(--duration-fast)]',
            checked
              ? 'translate-x-[20px] bg-text-on-accent'
              : 'translate-x-[2px] bg-text-primary',
          )}
        />
      </button>
    </div>
  );
}
