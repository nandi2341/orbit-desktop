import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Plus } from 'lucide-react';
import { Button } from '../../components/ui/index.ts';
import { useHabitsStore } from '../../stores/habitsStore.ts';
import type { HabitRecord } from '../../types/index.ts';
import { cn } from '../../utils/cn.ts';
import { HabitCard } from './components/HabitCard.tsx';
import { HabitFormModal } from './components/HabitFormModal.tsx';
import { HabitsSummaryBar } from './components/HabitsSummaryBar.tsx';
import { filterHabitsByTab, HABITS_FILTER_TABS } from './habitsHelpers.ts';

/**
 * Phase 8 (Stage 2) Habit Tracker workspace aligned with `design/reference/07-focus-habits/habits.jpg`.
 */
export function HabitsView() {
  const overview = useHabitsStore((s) => s.overview);
  const activeTab = useHabitsStore((s) => s.activeTab);
  const loading = useHabitsStore((s) => s.loading);
  const error = useHabitsStore((s) => s.error);
  const todayDate = useHabitsStore((s) => s.todayDate);

  const setActiveTab = useHabitsStore((s) => s.setActiveTab);
  const loadOverview = useHabitsStore((s) => s.loadOverview);
  const createHabit = useHabitsStore((s) => s.createHabit);
  const updateHabit = useHabitsStore((s) => s.updateHabit);
  const deleteHabit = useHabitsStore((s) => s.deleteHabit);
  const toggleHabitLog = useHabitsStore((s) => s.toggleHabitLog);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<HabitRecord | null>(null);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const allHabits = overview?.habits ?? [];
  const visibleHabits = useMemo(
    () => filterHabitsByTab(allHabits, activeTab),
    [allHabits, activeTab],
  );

  function openCreateModal() {
    setEditingHabit(null);
    setModalOpen(true);
  }

  function openEditModal(habit: HabitRecord) {
    setEditingHabit(habit);
    setModalOpen(true);
  }

  const emptyMessage =
    activeTab === 'remaining'
      ? 'All scheduled habits for today are done.'
      : activeTab === 'completed'
        ? 'No habits completed today yet.'
        : activeTab === 'today'
          ? 'No habits scheduled for today.'
          : 'No habits created yet.';

  return (
    <div className="flex w-full max-w-[1180px] min-w-0 flex-col gap-4">
      {/* Header */}
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-text-primary">
          Habits
        </h2>
        <p className="text-sm text-text-secondary">
          Track your daily routines.
        </p>
      </div>

      {/* Summary Bar */}
      {overview ? <HabitsSummaryBar summary={overview.summary} /> : null}

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void loadOverview();
            }}
            className="h-7 shrink-0 px-2.5 text-xs"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {/* Toolbar: Filter tabs + Add habit */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Filter habits"
          className="inline-flex flex-wrap items-center gap-1 rounded-md border border-border-subtle bg-surface p-1"
        >
          {HABITS_FILTER_TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'min-h-[32px] rounded-sm border px-3 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  isActive
                    ? 'border-accent-border bg-accent-soft text-text-primary'
                    : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={openCreateModal}
          className="h-9 px-3.5"
        >
          <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>Add habit</span>
        </Button>
      </div>

      {/* Habit cards grid */}
      {loading && !overview ? (
        <div className="rounded-lg border border-border-subtle bg-surface px-4 py-12 text-center text-sm text-text-muted">
          Loading habits...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleHabits.map((item) => (
            <HabitCard
              key={item.habit.id}
              item={item}
              todayDate={todayDate}
              onToggleLog={(habitId, logDate) => {
                void toggleHabitLog(habitId, logDate);
              }}
              onEdit={(target) => openEditModal(target.habit)}
            />
          ))}

          {visibleHabits.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-border-subtle bg-surface px-6 py-10 text-center md:col-span-1 xl:col-span-2">
              <p className="text-sm font-medium text-text-primary">{emptyMessage}</p>
              <p className="mt-1 text-xs text-text-muted">
                {allHabits.length === 0
                  ? 'Create your first daily routine to start building streaks.'
                  : 'Switch filter tabs or add a new habit to fill your schedule.'}
              </p>
            </div>
          ) : null}

          {/* Dashed quick-add card */}
          <button
            type="button"
            onClick={openCreateModal}
            className="flex min-h-[212px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border-strong bg-surface/40 px-4 py-8 text-text-secondary transition-colors duration-[var(--duration-fast)] hover:border-accent-border hover:bg-surface hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <Plus size={22} strokeWidth={1.8} aria-hidden="true" />
            <span className="text-sm font-medium">Add a habit</span>
          </button>
        </div>
      )}

      <HabitFormModal
        open={modalOpen}
        editingHabit={editingHabit}
        onClose={() => setModalOpen(false)}
        onCreate={createHabit}
        onUpdate={updateHabit}
        onDelete={deleteHabit}
      />
    </div>
  );
}
