import { CalendarPanel } from './components/CalendarPanel.tsx';
import { DashboardHeader } from './components/DashboardHeader.tsx';
import { FocusTimerPanel } from './components/FocusTimerPanel.tsx';
import { NowPlayingPanel } from './components/NowPlayingPanel.tsx';
import { ProductivitySummaryBar } from './components/ProductivitySummaryBar.tsx';
import { QuickNotesPanel } from './components/QuickNotesPanel.tsx';
import { StatSummaryCards } from './components/StatSummaryCards.tsx';
import { TodayTasksPanel } from './components/TodayTasksPanel.tsx';

/**
 * ORBIT Dashboard workspace (Phase 2.1).
 *
 * Implements the approved layout hierarchy from
 * `design/reference/01-dashboard/dashboard.jpg` using centralized CSS tokens,
 * reusable UI primitives, and explicitly labeled static/local preview state.
 */
export function DashboardView() {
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
