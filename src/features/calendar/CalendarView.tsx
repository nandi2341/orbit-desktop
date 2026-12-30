import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar as CalendarIcon, Trash2, X } from 'lucide-react';
import { Badge, Button } from '../../components/ui/index.ts';
import { isSqlitePersistence } from '../../services/registry.ts';
import { useAppStore } from '../../stores/appStore.ts';
import { useCalendarStore } from '../../stores/calendarStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import type { CalendarEvent, EntityId } from '../../types/index.ts';
import { TASKS_PREVIEW_SEED } from '../tasks/tasksPreviewData.ts';
import {
  buildMondayWeekDays,
  deriveCalendarTaskDeadlines,
  eventOccursOnDateKey,
  filterCalendarEvents,
  formatCalendarMonthYear,
  formatFullDateLabel,
  formatSelectedDayHeading,
  getLocalDateKey,
  parseLocalDateKey,
} from './calendarHelpers.ts';
import { CALENDAR_PREVIEW_SEED } from './calendarPreviewData.ts';
import { CalendarAgendaView } from './components/CalendarAgendaView.tsx';
import { CalendarDayView } from './components/CalendarDayView.tsx';
import { CalendarEventModal } from './components/CalendarEventModal.tsx';
import { CalendarMonthView } from './components/CalendarMonthView.tsx';
import { CalendarSelectedDayPanel } from './components/CalendarSelectedDayPanel.tsx';
import { CalendarToolbar } from './components/CalendarToolbar.tsx';
import { CalendarWeekView } from './components/CalendarWeekView.tsx';

/**
 * ORBIT Calendar workspace (Phase 4).
 *
 * Closely follows `design/reference/05-calendar/calendar_1.jpg` and `calendar_2.jpg`:
 * - Top card: period navigation, Month/Week/Day/Agenda switcher, search, filters,
 *   + Add event, category legend, and Tasks visibility toggle.
 * - Bottom card: Selected day split panel showing editable Calendar events (left)
 *   and read-only Task deadline projections from `useTasksStore` (right).
 */
export function CalendarView() {
  const navigate = useAppStore((state) => state.navigate);

  const events = useCalendarStore((state) => state.events);
  const viewMode = useCalendarStore((state) => state.viewMode);
  const selectedDateKey = useCalendarStore((state) => state.selectedDateKey);
  const cursorDateKey = useCalendarStore((state) => state.cursorDateKey);
  const selectedCategory = useCalendarStore((state) => state.selectedCategory);
  const showTaskDeadlines = useCalendarStore((state) => state.showTaskDeadlines);
  const showCompletedTasks = useCalendarStore((state) => state.showCompletedTasks);
  const searchQuery = useCalendarStore((state) => state.searchQuery);
  const loading = useCalendarStore((state) => state.loading);
  const error = useCalendarStore((state) => state.error);

  const loadCalendar = useCalendarStore((state) => state.load);
  const setViewMode = useCalendarStore((state) => state.setViewMode);
  const setSelectedDateKey = useCalendarStore((state) => state.setSelectedDateKey);
  const setCursorDateKey = useCalendarStore((state) => state.setCursorDateKey);
  const goToToday = useCalendarStore((state) => state.goToToday);
  const stepPeriod = useCalendarStore((state) => state.stepPeriod);
  const toggleCategoryFilter = useCalendarStore((state) => state.toggleCategoryFilter);
  const toggleShowTaskDeadlines = useCalendarStore((state) => state.toggleShowTaskDeadlines);
  const setShowCompletedTasks = useCalendarStore((state) => state.setShowCompletedTasks);
  const setSearchQuery = useCalendarStore((state) => state.setSearchQuery);
  const clearFilters = useCalendarStore((state) => state.clearFilters);
  const clearError = useCalendarStore((state) => state.clearError);
  const createEvent = useCalendarStore((state) => state.createEvent);
  const updateEvent = useCalendarStore((state) => state.updateEvent);
  const deleteEvent = useCalendarStore((state) => state.deleteEvent);

  // Single source of truth for Tasks deadlines (read-only projection).
  const tasks = useTasksStore((state) => state.tasks);
  const projects = useTasksStore((state) => state.projects);
  const loadTasks = useTasksStore((state) => state.load);

  const [referenceNowMs] = useState(() => Date.now());
  const todayKey = useMemo(() => getLocalDateKey(new Date(referenceNowMs)), [referenceNowMs]);
  const todayFullLabel = useMemo(
    () => formatFullDateLabel(new Date(referenceNowMs)),
    [referenceNowMs],
  );

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<EntityId | null>(null);
  const [confirmDeleteEvent, setConfirmDeleteEvent] = useState<CalendarEvent | null>(null);

  useEffect(() => {
    void loadCalendar(CALENDAR_PREVIEW_SEED, referenceNowMs);
    void loadTasks(TASKS_PREVIEW_SEED, referenceNowMs);
  }, [loadCalendar, loadTasks, referenceNowMs]);

  useEffect(() => {
    if (!confirmDeleteEvent) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setConfirmDeleteEvent(null);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmDeleteEvent]);

  const filteredEvents = useMemo(
    () => filterCalendarEvents(events, { selectedCategory, searchQuery }),
    [events, selectedCategory, searchQuery],
  );

  const projectedDeadlines = useMemo(
    () =>
      deriveCalendarTaskDeadlines(tasks, projects, {
        showCompleted: showCompletedTasks,
        searchQuery,
        nowMs: referenceNowMs,
      }),
    [tasks, projects, showCompletedTasks, searchQuery, referenceNowMs],
  );

  const selectedDayEvents = useMemo(
    () => filteredEvents.filter((event) => eventOccursOnDateKey(event, selectedDateKey)),
    [filteredEvents, selectedDateKey],
  );

  const selectedDayDeadlines = useMemo(
    () => projectedDeadlines.filter((item) => item.dateKey === selectedDateKey),
    [projectedDeadlines, selectedDateKey],
  );

  const editingEvent = useMemo(
    () => (editingEventId ? (events.find((ev) => ev.id === editingEventId) ?? null) : null),
    [events, editingEventId],
  );

  const periodLabel = useMemo(() => {
    const cursor = parseLocalDateKey(cursorDateKey);
    if (viewMode === 'week') {
      const days = buildMondayWeekDays(cursorDateKey);
      const first = days[0]?.date ?? cursor;
      const last = days[6]?.date ?? cursor;
      if (first.getMonth() === last.getMonth()) {
        return formatCalendarMonthYear(first);
      }
      return `${first.toLocaleDateString('en-US', { month: 'short' })} – ${last.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`;
    }
    if (viewMode === 'day') {
      return formatSelectedDayHeading(cursorDateKey);
    }
    return formatCalendarMonthYear(cursor);
  }, [viewMode, cursorDateKey]);

  function openCreateModal() {
    setEditingEventId(null);
    setModalOpen(true);
  }

  function openEditModal(event: CalendarEvent) {
    setEditingEventId(event.id);
    setModalOpen(true);
  }

  function handleSelectDate(dateKey: string) {
    setSelectedDateKey(dateKey);
    if (viewMode === 'day') {
      setCursorDateKey(dateKey);
    }
  }

  function handleOpenTasksWorkspace() {
    navigate('tasks');
  }

  function requestDelete(event: CalendarEvent) {
    setModalOpen(false);
    setConfirmDeleteEvent(event);
  }

  return (
    <div className="flex w-full max-w-[1240px] min-w-0 flex-col gap-4">
      {/* Workspace header */}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em] text-text-primary">
              Calendar
            </h2>
            <Badge tone="neutral" className="text-[11px]">
              {isSqlitePersistence() ? 'Local SQLite' : 'In-memory preview'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            Your schedule at a glance.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-text-secondary">
          <CalendarIcon size={14} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <span>{todayFullLabel}</span>
        </div>
      </header>

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="inline-flex h-5 w-5 items-center justify-center rounded-sm hover:bg-surface-hover"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Main Calendar card */}
      <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
        <CalendarToolbar
          periodLabel={periodLabel}
          viewMode={viewMode}
          selectedCategory={selectedCategory}
          showTaskDeadlines={showTaskDeadlines}
          showCompletedTasks={showCompletedTasks}
          searchQuery={searchQuery}
          onStepPeriod={stepPeriod}
          onGoToday={() => goToToday(referenceNowMs)}
          onViewModeChange={setViewMode}
          onToggleCategory={toggleCategoryFilter}
          onToggleShowTasks={toggleShowTaskDeadlines}
          onToggleShowCompletedTasks={setShowCompletedTasks}
          onSearchChange={setSearchQuery}
          onClearFilters={clearFilters}
          onAddEvent={openCreateModal}
        />

        {loading && events.length === 0 ? (
          <div className="flex items-center justify-center py-20 text-xs text-text-muted">
            Loading calendar workspace…
          </div>
        ) : viewMode === 'month' ? (
          <CalendarMonthView
            cursorDateKey={cursorDateKey}
            selectedDateKey={selectedDateKey}
            todayKey={todayKey}
            events={filteredEvents}
            deadlines={projectedDeadlines}
            showTaskDeadlines={showTaskDeadlines}
            onSelectDate={handleSelectDate}
            onSelectEvent={openEditModal}
          />
        ) : viewMode === 'week' ? (
          <CalendarWeekView
            cursorDateKey={cursorDateKey}
            selectedDateKey={selectedDateKey}
            todayKey={todayKey}
            events={filteredEvents}
            deadlines={projectedDeadlines}
            showTaskDeadlines={showTaskDeadlines}
            onSelectDate={handleSelectDate}
            onSelectEvent={openEditModal}
            onOpenTasksWorkspace={handleOpenTasksWorkspace}
          />
        ) : viewMode === 'day' ? (
          <CalendarDayView
            cursorDateKey={cursorDateKey}
            events={filteredEvents}
            deadlines={projectedDeadlines}
            showTaskDeadlines={showTaskDeadlines}
            onSelectEvent={openEditModal}
            onAddEventForDay={openCreateModal}
            onOpenTasksWorkspace={handleOpenTasksWorkspace}
          />
        ) : (
          <CalendarAgendaView
            cursorDateKey={cursorDateKey}
            todayKey={todayKey}
            events={filteredEvents}
            deadlines={projectedDeadlines}
            showTaskDeadlines={showTaskDeadlines}
            onSelectDate={handleSelectDate}
            onSelectEvent={openEditModal}
            onOpenTasksWorkspace={handleOpenTasksWorkspace}
          />
        )}
      </div>

      {/* Selected Day Split Panel (matches calendar_2.jpg) */}
      <CalendarSelectedDayPanel
        selectedDateKey={selectedDateKey}
        events={selectedDayEvents}
        deadlines={selectedDayDeadlines}
        onEditEvent={openEditModal}
        onAddEventForDay={openCreateModal}
        onOpenTasksWorkspace={handleOpenTasksWorkspace}
      />

      {/* Event Create/Edit Modal */}
      <CalendarEventModal
        open={modalOpen}
        editingEvent={editingEvent}
        defaultDateKey={selectedDateKey}
        onClose={() => setModalOpen(false)}
        onCreate={async (input) => Boolean(await createEvent(input))}
        onUpdate={async (id, input) => Boolean(await updateEvent(id, input))}
        getLatestError={() => useCalendarStore.getState().error}
        onRequestDelete={requestDelete}
      />

      {/* Delete confirmation dialog */}
      {confirmDeleteEvent ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="calendar-delete-dialog-title"
          aria-describedby="calendar-delete-dialog-desc"
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/75 p-4"
        >
          <div className="w-full max-w-sm rounded-lg border border-border-strong bg-surface-elevated p-5 shadow-elevated">
            <h4
              id="calendar-delete-dialog-title"
              className="text-sm font-semibold text-text-primary"
            >
              Delete event?
            </h4>
            <p
              id="calendar-delete-dialog-desc"
              className="mt-1.5 text-xs leading-relaxed text-text-secondary"
            >
              &ldquo;{confirmDeleteEvent.title}&rdquo; will be permanently removed
              {isSqlitePersistence()
                ? ' from local storage.'
                : ' from this in-memory preview session.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                autoFocus
                onClick={() => setConfirmDeleteEvent(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  await deleteEvent(confirmDeleteEvent.id);
                  setConfirmDeleteEvent(null);
                }}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Delete event</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
