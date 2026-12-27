import { useEffect, useRef, useState } from 'react';
import {
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { CalendarViewMode } from '../../../stores/calendarStore.ts';
import type { CalendarEventCategory } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { CALENDAR_CATEGORIES } from '../calendarHelpers.ts';

interface CalendarToolbarProps {
  periodLabel: string;
  viewMode: CalendarViewMode;
  selectedCategory: CalendarEventCategory | 'all';
  showTaskDeadlines: boolean;
  showCompletedTasks: boolean;
  searchQuery: string;
  onStepPeriod: (delta: number) => void;
  onGoToday: () => void;
  onViewModeChange: (mode: CalendarViewMode) => void;
  onToggleCategory: (category: CalendarEventCategory) => void;
  onToggleShowTasks: () => void;
  onToggleShowCompletedTasks: (show: boolean) => void;
  onSearchChange: (query: string) => void;
  onClearFilters: () => void;
  onAddEvent: () => void;
}

const VIEW_MODES: readonly { id: CalendarViewMode; label: string }[] = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
  { id: 'agenda', label: 'Agenda' },
];

export function CalendarToolbar({
  periodLabel,
  viewMode,
  selectedCategory,
  showTaskDeadlines,
  showCompletedTasks,
  searchQuery,
  onStepPeriod,
  onGoToday,
  onViewModeChange,
  onToggleCategory,
  onToggleShowTasks,
  onToggleShowCompletedTasks,
  onSearchChange,
  onClearFilters,
  onAddEvent,
}: CalendarToolbarProps) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const hasActiveFilters =
    selectedCategory !== 'all' || !showTaskDeadlines || !showCompletedTasks || searchQuery.trim().length > 0;

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!filterOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (filterRef.current && event.target instanceof Node && !filterRef.current.contains(event.target)) {
        setFilterOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setFilterOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [filterOpen]);

  return (
    <div className="flex flex-col border-b border-border-subtle">
      {/* Main toolbar row */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
        {/* Left: Month title, nav arrows, Today */}
        <div className="flex min-w-0 items-center gap-2">
          <h3 className="min-w-0 truncate text-[17px] font-semibold tracking-[-0.015em] text-text-primary">
            {periodLabel}
          </h3>
          <div className="flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => onStepPeriod(-1)}
              aria-label={`Previous ${viewMode === 'agenda' ? 'month' : viewMode}`}
              className="h-7 w-7"
            >
              <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => onStepPeriod(1)}
              aria-label={`Next ${viewMode === 'agenda' ? 'month' : viewMode}`}
              className="h-7 w-7"
            >
              <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
            </Button>
          </div>
          <Button variant="secondary" size="sm" onClick={onGoToday} className="ml-0.5 h-7 px-3 text-xs">
            Today
          </Button>
        </div>

        {/* Center: View selector segmented control */}
        <div
          role="tablist"
          aria-label="Calendar view mode"
          className="inline-flex items-center rounded-md border border-border-subtle bg-bg/70 p-0.5"
        >
          {VIEW_MODES.map((mode) => {
            const active = viewMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onViewModeChange(mode.id)}
                className={cn(
                  'rounded-[5px] px-3 py-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  active
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                {mode.label}
              </button>
            );
          })}
        </div>

        {/* Right: Search, Filter, + Add event */}
        <div className="flex items-center gap-1.5">
          {searchOpen || searchQuery.trim().length > 0 ? (
            <div className="flex h-8 items-center gap-1.5 rounded-md border border-border-subtle bg-bg px-2.5">
              <Search size={13} strokeWidth={1.9} className="shrink-0 text-text-muted" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    onSearchChange('');
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search schedule…"
                aria-label="Search calendar events and task deadlines"
                className="w-32 bg-transparent text-xs text-text-primary placeholder:text-text-muted focus:outline-none sm:w-40"
              />
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setSearchOpen(false);
                }}
                aria-label="Clear search"
                className="inline-flex h-4 w-4 items-center justify-center rounded-sm text-text-muted hover:text-text-primary"
              >
                <X size={12} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          ) : (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={() => setSearchOpen(true)}
              aria-label="Search calendar"
              title="Search events and tasks"
              className="h-8 w-8"
            >
              <Search size={15} strokeWidth={1.85} aria-hidden="true" />
            </Button>
          )}

          <div ref={filterRef} className="relative">
            <Button
              variant={filterOpen || hasActiveFilters ? 'secondary' : 'ghost'}
              size="sm"
              iconOnly
              onClick={() => setFilterOpen((prev) => !prev)}
              aria-expanded={filterOpen}
              aria-label="Filter calendar display"
              title="Filter options"
              className={cn('h-8 w-8', hasActiveFilters && 'border-accent-border text-accent')}
            >
              <SlidersHorizontal size={15} strokeWidth={1.85} aria-hidden="true" />
            </Button>

            {filterOpen ? (
              <div
                role="dialog"
                aria-label="Calendar display filters"
                className="absolute right-0 z-[var(--z-overlay)] mt-1.5 w-60 rounded-lg border border-border-strong bg-surface-elevated p-3 shadow-elevated"
              >
                <div className="flex items-center justify-between pb-2">
                  <span className="text-xs font-semibold text-text-primary">Display filters</span>
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={onClearFilters}
                      className="text-[11px] font-medium text-accent hover:underline"
                    >
                      Reset
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-col gap-2 border-t border-border-subtle pt-2.5">
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-text-secondary">
                    <span>Show task deadlines</span>
                    <input
                      type="checkbox"
                      checked={showTaskDeadlines}
                      onChange={onToggleShowTasks}
                      className="h-3.5 w-3.5 rounded-sm accent-accent"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between gap-2 text-xs text-text-secondary">
                    <span>Show completed tasks</span>
                    <input
                      type="checkbox"
                      checked={showCompletedTasks}
                      disabled={!showTaskDeadlines}
                      onChange={(event) => onToggleShowCompletedTasks(event.target.checked)}
                      className="h-3.5 w-3.5 rounded-sm accent-accent disabled:opacity-45"
                    />
                  </label>
                </div>

                <p className="mt-2.5 border-t border-border-subtle pt-2 text-[11px] leading-snug text-text-muted">
                  Click any category dot in the legend bar to isolate that event category.
                </p>
              </div>
            ) : null}
          </div>

          <Button variant="primary" size="sm" onClick={onAddEvent} className="ml-0.5 h-8 px-3">
            <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
            <span>Add event</span>
          </Button>
        </div>
      </div>

      {/* Category legend + Tasks toggle row */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle/70 px-4 py-2 sm:px-5">
        <div
          role="group"
          aria-label="Filter events by category"
          className="flex flex-wrap items-center gap-x-3 gap-y-1.5"
        >
          {CALENDAR_CATEGORIES.map((category) => {
            const isSelected = selectedCategory === category.id;
            const isDimmed = selectedCategory !== 'all' && !isSelected;
            return (
              <button
                key={category.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onToggleCategory(category.id)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-pill px-2 py-0.5 text-[11.5px] font-medium transition-opacity duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  isSelected
                    ? 'bg-surface-elevated text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  isDimmed && 'opacity-45',
                )}
              >
                <span
                  className={cn('h-2 w-2 shrink-0 rounded-pill', category.dotClass)}
                  aria-hidden="true"
                />
                <span>{category.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          aria-pressed={showTaskDeadlines}
          onClick={onToggleShowTasks}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-[11.5px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
            showTaskDeadlines
              ? 'border-border-subtle bg-surface-elevated/70 text-text-primary'
              : 'border-transparent text-text-muted hover:bg-surface-hover hover:text-text-secondary',
          )}
          title="Toggle read-only task deadline indicators"
        >
          <CheckSquare
            size={12.5}
            strokeWidth={1.9}
            className={showTaskDeadlines ? 'text-accent' : 'text-text-muted'}
            aria-hidden="true"
          />
          <span>Tasks</span>
        </button>
      </div>
    </div>
  );
}
