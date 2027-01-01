import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../../../utils/cn.ts';

export interface OrbitBarSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}

export function OrbitBarSlider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: OrbitBarSliderProps) {
  const span = Math.max(1, max - min);
  const percent = Math.max(0, Math.min(100, ((value - min) / span) * 100));

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-text-primary">
          {label}
        </label>
        <span className="inline-flex min-w-[52px] items-center justify-center rounded-md border border-border bg-bg px-2 py-0.5 text-xs font-medium text-text-primary tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        style={{
          background: `linear-gradient(to right, var(--color-accent) ${percent}%, var(--color-surface-elevated) ${percent}%)`,
        }}
        className="orbit-volume-slider h-1.5 w-full rounded-pill focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      />
    </div>
  );
}

export interface OrbitBarSelectOption<T extends string> {
  value: T;
  label: string;
}

export interface OrbitBarSelectProps<T extends string> {
  id: string;
  label: string;
  description?: string;
  value: T;
  options: readonly OrbitBarSelectOption<T>[];
  leadingIcon?: ReactNode;
  onChange: (value: T) => void;
  compact?: boolean;
  className?: string;
}

export function OrbitBarSelect<T extends string>({
  id,
  label,
  description,
  value,
  options,
  leadingIcon,
  onChange,
  compact = false,
  className,
}: OrbitBarSelectProps<T>) {
  return (
    <div
      className={cn(
        'flex items-center justify-between gap-4',
        className,
      )}
    >
      {!compact ? (
        <div className="flex min-w-0 flex-col gap-0.5">
          <label htmlFor={id} className="text-sm font-medium text-text-primary">
            {label}
          </label>
          {description ? (
            <p className="text-xs leading-normal text-text-muted">{description}</p>
          ) : null}
        </div>
      ) : null}

      <div className="relative inline-flex shrink-0 items-center">
        {leadingIcon ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 inline-flex items-center text-text-secondary"
          >
            {leadingIcon}
          </span>
        ) : null}
        <select
          id={id}
          aria-label={compact ? label : undefined}
          value={value}
          onChange={(event) => onChange(event.target.value as T)}
          className={cn(
            'h-8 appearance-none rounded-md border border-border bg-bg pr-8 text-xs font-medium text-text-primary transition-colors duration-[var(--duration-fast)] hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
            leadingIcon ? 'pl-8' : 'pl-3',
            compact ? 'min-w-[122px]' : 'min-w-[136px]',
          )}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden="true"
          className="pointer-events-none absolute right-2.5 text-text-muted"
        />
      </div>
    </div>
  );
}

export interface OrbitBarCardHeaderProps {
  icon: ReactNode;
  title: string;
  action?: ReactNode;
}

export function OrbitBarCardHeader({ icon, title, action }: OrbitBarCardHeaderProps) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex shrink-0 items-center text-accent" aria-hidden="true">
          {icon}
        </span>
        <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
