import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '../../utils/cn.ts';

export type CardVariant = 'default' | 'elevated' | 'subtle' | 'interactive' | 'glass';
export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: CardVariant;
  padding?: CardPadding;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<CardVariant, string> = {
  default: 'bg-surface border border-border-subtle shadow-card',
  elevated: 'bg-surface-elevated border border-border-strong shadow-elevated',
  subtle: 'bg-bg border border-border-subtle',
  interactive:
    'bg-surface border border-border-subtle shadow-card transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:border-border-strong',
  glass: 'orbit-glass border border-border-subtle shadow-card',
};

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: 'p-0',
  sm: 'p-3.5',
  md: 'p-5',
  lg: 'p-7',
};

export function Card({
  variant = 'default',
  padding = 'md',
  className,
  children,
  ...rest
}: CardProps) {
  return (
    <div
      className={cn('rounded-lg', VARIANT_CLASSES[variant], PADDING_CLASSES[padding], className)}
      {...rest}
    >
      {children}
    </div>
  );
}
