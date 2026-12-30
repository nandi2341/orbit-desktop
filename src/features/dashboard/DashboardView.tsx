import { useEffect, useState } from 'react';
import { CALENDAR_PREVIEW_SEED } from '../calendar/calendarPreviewData.ts';
import { NOTES_PREVIEW_SEED } from '../notes/notesPreviewData.ts';
import { TASKS_PREVIEW_SEED } from '../tasks/tasksPreviewData.ts';
import { useCalendarStore } from '../../stores/calendarStore.ts';
import { useNotesStore } from '../../stores/notesStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import { CalendarPanel } from './components/CalendarPanel.tsx';
import { DashboardHeader } from './components/DashboardHeader.tsx';
import { FocusTimerPanel } from './components/FocusTimerPanel.tsx';
import { NowPlayingPanel } from './components/NowPlayingPanel.tsx';
import { ProductivitySummaryBar } from './components/ProductivitySummaryBar.tsx';
import { QuickNotesPanel } from './components/QuickNotesPanel.tsx';
import { StatSummaryCards } from './components/StatSummaryCards.tsx';
import { TodayTasksPanel } from './components/TodayTasksPanel.tsx';

/**
 * ORBIT Dashboard workspace (Phase 2 UI + Phase 3/4 shared-store integration).
 *
 * Task summaries, Today's Tasks, Quick Notes, Calendar panel, and Upcoming Events
 * derive live from `useTasksStore`, `useNotesStore`, and `useCalendarStore`
 * (SQLite IPC on desktop via Phase 5; in-memory preview adapters in browser/tests).
 * Music panel remains a preview shell until Phase 6; Focus and Habits until Phase 8.
 */
export function DashboardView() {
  const loadTasks = useTasksStore((state) => state.load);
  const loadNotes = useNotesStore((state) => state.load);
  const loadCalendar = useCalendarStore((state) => state.load);
  const [referenceNowMs] = useState(() => Date.now());

  useEffect(() => {
    void loadTasks(TASKS_PREVIEW_SEED, referenceNowMs);
    void loadNotes(NOTES_PREVIEW_SEED, referenceNowMs);
    void loadCalendar(CALENDAR_PREVIEW_SEED, referenceNowMs);
  }, [loadTasks, loadNotes, loadCalendar, referenceNowMs]);

  return (
    <div className="flex w-full max-w-[1180px] min-w-0 flex-col gap-3.5">
      <DashboardHeader />
      <StatSummaryCards />

      <div className="grid min-w-0 grid-cols-1 gap-3.5 lg:grid-cols-12">
        <div className="flex min-w-0 lg:col-span-7 [&>*]:w-full">
          <TodayTasksPanel />
        </div>
        <div className="flex min-w-0 lg:col-span-5 [&>*]:w-full">
          <CalendarPanel />
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3.5 lg:grid-cols-3">
        <QuickNotesPanel />
        <FocusTimerPanel />
        <NowPlayingPanel />
      </div>

      <ProductivitySummaryBar />
    </div>
  );
}
