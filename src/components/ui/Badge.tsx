import type { ReactNode } from 'react';
import { cn } from '../../utils/cn.ts';

export type BadgeTone = 'neutral' | 'accent' | 'secondary' | 'ready' | 'warning' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-surface-elevated border-border-subtle text-text-secondary',
  accent: 'bg-accent-soft border-accent-border text-accent',
  secondary: 'bg-accent-secondary-soft border-accent-secondary-border text-accent-secondary',
  ready: 'bg-ready-soft border-ready-border text-ready',
  warning: 'bg-warning-soft border-warning-border text-warning',
  danger: 'bg-danger-soft border-danger-border text-danger',
};

export function Badge({ tone = 'neutral', className, children }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap transition-colors duration-[var(--duration-fast)]',
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
