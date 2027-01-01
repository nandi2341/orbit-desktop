import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ThemeColorTokenKey, ThemeTokenOverrides } from '../../../types/theme.ts';
import { cn } from '../../../utils/cn.ts';
import {
  colorToInputHex,
  formatRgbTriplet,
  normalizeHex,
} from '../contrast.ts';
import {
  ADVANCED_COLOR_CATEGORIES,
  ADVANCED_COLOR_FIELDS,
  type AdvancedColorCategory,
} from '../themePresets.ts';

export interface AdvancedColorsAccordionProps {
  open: boolean;
  onToggle: () => void;
  resolvedTokens: Record<ThemeColorTokenKey, string>;
  overrides: ThemeTokenOverrides;
  hasAnyOverride: boolean;
  onChangeToken: (key: ThemeColorTokenKey, value: string) => void;
  onResetToken: (key: ThemeColorTokenKey) => void;
  onRestoreDefaults: () => void;
}

interface ColorTokenRowProps {
  tokenKey: ThemeColorTokenKey;
  label: string;
  value: string;
  isOverridden: boolean;
  onChange: (value: string) => void;
  onReset: () => void;
}

function ColorTokenRow({
  tokenKey,
  label,
  value,
  isOverridden,
  onChange,
  onReset,
}: ColorTokenRowProps) {
  const inputHex = colorToInputHex(value);
  const [draftText, setDraftText] = useState(inputHex);

  useEffect(() => {
    setDraftText(inputHex);
  }, [inputHex]);

  function handleTextChange(raw: string) {
    setDraftText(raw);
    const normalized = normalizeHex(raw);
    if (normalized) {
      onChange(normalized);
    }
  }

  function handleTextBlur() {
    const normalized = normalizeHex(draftText);
    if (normalized) {
      setDraftText(normalized);
      onChange(normalized);
    } else {
      setDraftText(inputHex);
    }
  }

  const inputId = `theme-token-${tokenKey.replace(/[^a-z0-9]/gi, '-')}`;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-2.5">
      <div className="flex min-w-0 flex-1 flex-col">
        <label htmlFor={inputId} className="truncate text-sm font-medium text-text-primary">
          {label}
        </label>
        <span className="truncate font-mono text-[11px] text-text-muted">{tokenKey}</span>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span className="hidden font-mono text-xs tabular-nums text-text-muted sm:inline">
          {formatRgbTriplet(value)}
        </span>

        <div className="flex items-center gap-1.5 rounded-md border border-border bg-bg px-2 py-1 focus-within:border-accent-border">
          <label
            className="relative inline-flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-[4px] border border-border-strong"
            style={{ backgroundColor: value }}
            title={`Pick color for ${label}`}
          >
            <input
              type="color"
              value={inputHex}
              onChange={(e) => onChange(e.target.value.toUpperCase())}
              aria-label={`Color picker for ${label}`}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
          <input
            id={inputId}
            type="text"
            value={draftText}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={handleTextBlur}
            maxLength={7}
            spellCheck={false}
            aria-label={`${label} hex value`}
            className="w-[70px] bg-transparent font-mono text-xs uppercase text-text-primary focus:outline-none"
          />
        </div>

        <button
          type="button"
          onClick={onReset}
          disabled={!isOverridden}
          aria-label={`Reset ${label} to default`}
          title={`Reset ${label}`}
          className={cn(
            'inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-text-muted transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
            isOverridden
              ? 'hover:border-border hover:bg-surface-hover hover:text-text-primary'
              : 'opacity-35',
          )}
        >
          <RotateCcw size={13} strokeWidth={1.85} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/**
 * Collapsible advanced color token editor with 5 semantic categories.
 */
export function AdvancedColorsAccordion({
  open,
  onToggle,
  resolvedTokens,
  overrides,
  hasAnyOverride,
  onChangeToken,
  onResetToken,
  onRestoreDefaults,
}: AdvancedColorsAccordionProps) {
  const [activeCategory, setActiveCategory] = useState<AdvancedColorCategory>('background');
  const fields = ADVANCED_COLOR_FIELDS.filter((f) => f.category === activeCategory);

  return (
    <section className="rounded-xl border border-border-subtle bg-surface">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-xl px-5 py-4 text-left transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
      >
        <span className="flex items-center gap-2.5">
          <SlidersHorizontal size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <span className={cn('text-sm font-semibold', open ? 'text-accent' : 'text-text-primary')}>
            Advanced colors
          </span>
        </span>
        {open ? (
          <ChevronUp size={16} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
        ) : (
          <ChevronDown size={16} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
        )}
      </button>

      {open ? (
        <div className="border-t border-border-subtle px-5 pt-4 pb-5">
          <div
            role="tablist"
            aria-label="Advanced color categories"
            className="mb-3 flex flex-wrap items-center gap-1 border-b border-border-subtle pb-2"
          >
            {ADVANCED_COLOR_CATEGORIES.map((category) => {
              const isSelected = activeCategory === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActiveCategory(category.id)}
                  className={cn(
                    'rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    isSelected
                      ? 'border-accent-border bg-accent-soft text-accent'
                      : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  {category.label}
                </button>
              );
            })}
          </div>

          <div className="divide-y divide-border-subtle">
            {fields.map((field) => (
              <ColorTokenRow
                key={field.key}
                tokenKey={field.key}
                label={field.label}
                value={resolvedTokens[field.key]}
                isOverridden={Boolean(overrides[field.key])}
                onChange={(val) => onChangeToken(field.key, val)}
                onReset={() => onResetToken(field.key)}
              />
            ))}
          </div>

          <div className="mt-4 pt-2">
            <button
              type="button"
              onClick={onRestoreDefaults}
              disabled={!hasAnyOverride}
              className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-medium text-accent transition-colors duration-[var(--duration-fast)] hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
            >
              <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
              <span>Restore default colors</span>
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
