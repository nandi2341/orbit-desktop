import { useEffect, useState } from 'react';
import { useFocusStore } from '../../stores/focusStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import { TASKS_PREVIEW_SEED } from '../tasks/tasksPreviewData.ts';
import { FocusHistoryModal } from './components/FocusHistoryModal.tsx';
import { FocusMusicCard } from './components/FocusMusicCard.tsx';
import { FocusStatsPanel } from './components/FocusStatsPanel.tsx';
import { FocusTimerCard } from './components/FocusTimerCard.tsx';

/**
 * Phase 8 (Stage 1) Focus workspace aligned with `design/reference/07-focus-habits/`.
 * Uses global `useFocusStore` so the timer continues accurately across route changes
 * and stays synchronized with Orbit Bar.
 */
export function FocusView() {
  const loadOverview = useFocusStore((s) => s.loadOverview);
  const loadTasks = useTasksStore((s) => s.load);
  const [historyOpen, setHistoryOpen] = useState(false);

  useEffect(() => {
    void loadOverview();
    void loadTasks(TASKS_PREVIEW_SEED, Date.now());
  }, [loadOverview, loadTasks]);

  // Immediately reconcile countdown when the window regains visibility or focus
  // after being minimized or throttled by WebView2.
  useEffect(() => {
    function handleClockSync() {
      useFocusStore.getState().tick();
    }
    window.addEventListener('focus', handleClockSync);
    document.addEventListener('visibilitychange', handleClockSync);
    return () => {
      window.removeEventListener('focus', handleClockSync);
      document.removeEventListener('visibilitychange', handleClockSync);
    };
  }, []);

  return (
    <div className="flex w-full max-w-[1180px] min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-text-primary">
          Focus
        </h2>
        <p className="text-sm text-text-secondary">
          Make time for uninterrupted work.
        </p>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-7">
          <FocusTimerCard />
          <FocusMusicCard />
        </div>

        <div className="min-w-0 lg:col-span-5">
          <FocusStatsPanel onOpenHistory={() => setHistoryOpen(true)} />
        </div>
      </div>

      <FocusHistoryModal
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}
