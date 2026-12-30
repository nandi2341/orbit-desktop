import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Trash2, X } from 'lucide-react';
import { Badge, Button } from '../../components/ui/index.ts';
import { isSqlitePersistence } from '../../services/registry.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import type { EntityId, Task, TaskStatus } from '../../types/index.ts';
import { TaskEditorModal } from './components/TaskEditorModal.tsx';
import { TasksBoardView } from './components/TasksBoardView.tsx';
import { TasksCalendarView } from './components/TasksCalendarView.tsx';
import { TasksListView } from './components/TasksListView.tsx';
import { TasksSummaryCard } from './components/TasksSummaryCard.tsx';
import { TasksToolbar } from './components/TasksToolbar.tsx';
import { computeTaskSummary, filterAndSortTasks } from './tasksHelpers.ts';
import { TASKS_PREVIEW_SEED } from './tasksPreviewData.ts';

function getTodayDefaultDueIso(referenceNowMs: number): string {
  const date = new Date(referenceNowMs);
  date.setHours(17, 0, 0, 0);
  return date.toISOString();
}

/**
 * ORBIT Tasks workspace (Phase 3.2).
 *
 * Implements the approved layout from `design/reference/04-tasks/tasks.jpg`
 * (summary progress card, tabs, List/Board/Calendar views, search/project/filter/sort,
 * subtasks, and quick add) backed by `ServiceRegistry` -> `TasksRepository` in-memory adapter.
 */
export function TasksView() {
  const tasks = useTasksStore((state) => state.tasks);
  const projects = useTasksStore((state) => state.projects);
  const activeTab = useTasksStore((state) => state.activeTab);
  const viewMode = useTasksStore((state) => state.viewMode);
  const selectedProjectId = useTasksStore((state) => state.selectedProjectId);
  const filterPriority = useTasksStore((state) => state.filterPriority);
  const filterStatus = useTasksStore((state) => state.filterStatus);
  const searchQuery = useTasksStore((state) => state.searchQuery);
  const sortBy = useTasksStore((state) => state.sortBy);
  const loading = useTasksStore((state) => state.loading);
  const error = useTasksStore((state) => state.error);

  const load = useTasksStore((state) => state.load);
  const setActiveTab = useTasksStore((state) => state.setActiveTab);
  const setViewMode = useTasksStore((state) => state.setViewMode);
  const setSelectedProjectId = useTasksStore((state) => state.setSelectedProjectId);
  const setFilterPriority = useTasksStore((state) => state.setFilterPriority);
  const setFilterStatus = useTasksStore((state) => state.setFilterStatus);
  const setSearchQuery = useTasksStore((state) => state.setSearchQuery);
  const setSortBy = useTasksStore((state) => state.setSortBy);
  const clearFilters = useTasksStore((state) => state.clearFilters);
  const clearError = useTasksStore((state) => state.clearError);
  const createTask = useTasksStore((state) => state.createTask);
  const updateTask = useTasksStore((state) => state.updateTask);
  const toggleTaskCompletion = useTasksStore((state) => state.toggleTaskCompletion);
  const setTaskStatus = useTasksStore((state) => state.setTaskStatus);
  const duplicateTask = useTasksStore((state) => state.duplicateTask);
  const deleteTask = useTasksStore((state) => state.deleteTask);
  const reorderTasks = useTasksStore((state) => state.reorderTasks);
  const addSubtask = useTasksStore((state) => state.addSubtask);
  const toggleSubtask = useTasksStore((state) => state.toggleSubtask);
  const deleteSubtask = useTasksStore((state) => state.deleteSubtask);
  const createProject = useTasksStore((state) => state.createProject);

  const [referenceNowMs] = useState(() => Date.now());
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<EntityId | null>(null);
  const [defaultModalStatus, setDefaultModalStatus] = useState<TaskStatus>('todo');
  const [confirmDeleteTask, setConfirmDeleteTask] = useState<Task | null>(null);

  useEffect(() => {
    void load(TASKS_PREVIEW_SEED, referenceNowMs);
  }, [load, referenceNowMs]);

  useEffect(() => {
    if (!confirmDeleteTask) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setConfirmDeleteTask(null);
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [confirmDeleteTask]);

  const summary = useMemo(
    () => computeTaskSummary(tasks, referenceNowMs),
    [tasks, referenceNowMs],
  );

  const visibleTasks = useMemo(
    () =>
      filterAndSortTasks(tasks, {
        activeTab,
        selectedProjectId,
        filterPriority,
        filterStatus,
        searchQuery,
        sortBy,
        projects,
        nowMs: referenceNowMs,
      }),
    [
      tasks,
      activeTab,
      selectedProjectId,
      filterPriority,
      filterStatus,
      searchQuery,
      sortBy,
      projects,
      referenceNowMs,
    ],
  );

  const editingTask = useMemo(
    () => (editingTaskId ? (tasks.find((t) => t.id === editingTaskId) ?? null) : null),
    [tasks, editingTaskId],
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedProjectId !== null ||
    filterPriority !== 'all' ||
    filterStatus !== 'all';

  const canReorder = sortBy === 'manual' && !hasActiveFilters && activeTab === 'all';
  const canReorderInView = sortBy === 'manual' && !hasActiveFilters;

  function openCreateModal(status: TaskStatus = 'todo') {
    setEditingTaskId(null);
    setDefaultModalStatus(status);
    setModalOpen(true);
  }

  function openEditModal(task: Task) {
    setEditingTaskId(task.id);
    setDefaultModalStatus(task.status);
    setModalOpen(true);
  }

  function requestDelete(task: Task) {
    setModalOpen(false);
    setConfirmDeleteTask(task);
  }

  const defaultDueIso =
    activeTab === 'today' ? getTodayDefaultDueIso(referenceNowMs) : null;

  return (
    <div className="flex w-full max-w-[1240px] min-w-0 flex-col gap-3.5">
      {/* Workspace header */}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em] text-text-primary">
              Tasks
            </h2>
            <Badge tone="neutral" className="text-[11px]">
              {isSqlitePersistence() ? 'Local SQLite' : 'In-memory preview'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            Manage your tasks for today.
          </p>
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

      {/* Top progress summary card */}
      <TasksSummaryCard summary={summary} onAddTask={() => openCreateModal('todo')} />

      {/* Main Tasks card */}
      <div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card">
        <TasksToolbar
          activeTab={activeTab}
          viewMode={viewMode}
          projects={projects}
          selectedProjectId={selectedProjectId}
          filterPriority={filterPriority}
          filterStatus={filterStatus}
          searchQuery={searchQuery}
          sortBy={sortBy}
          onTabChange={setActiveTab}
          onViewModeChange={setViewMode}
          onProjectChange={setSelectedProjectId}
          onCreateProject={async (name, color) => {
            await createProject({ name, color });
          }}
          onPriorityFilterChange={setFilterPriority}
          onStatusFilterChange={setFilterStatus}
          onSearchChange={setSearchQuery}
          onSortChange={setSortBy}
          onClearFilters={clearFilters}
        />

        {loading && tasks.length === 0 ? (
          <div className="flex items-center justify-center py-16 text-xs text-text-muted">
            Loading tasks workspace…
          </div>
        ) : viewMode === 'list' ? (
          <TasksListView
            tasks={visibleTasks}
            projects={projects}
            canReorder={canReorderInView}
            hasActiveFilters={hasActiveFilters}
            nowMs={referenceNowMs}
            onToggleComplete={(id) => void toggleTaskCompletion(id)}
            onChangeStatus={(id, status) => void setTaskStatus(id, status)}
            onEditTask={openEditModal}
            onDuplicateTask={(id) => void duplicateTask(id)}
            onRequestDelete={requestDelete}
            onReorder={(orderedVisibleIds) => {
              if (canReorder) {
                void reorderTasks(orderedVisibleIds);
              } else {
                const rest = tasks
                  .map((t) => t.id)
                  .filter((id) => !orderedVisibleIds.includes(id));
                void reorderTasks([...orderedVisibleIds, ...rest]);
              }
            }}
            onQuickAdd={async (title) => {
              await createTask({
                title,
                priority: 'medium',
                status: activeTab === 'completed' ? 'done' : 'todo',
                projectId: selectedProjectId,
                dueAt: defaultDueIso,
              });
            }}
            onClearFilters={clearFilters}
            onOpenCreateModal={() => openCreateModal('todo')}
          />
        ) : viewMode === 'board' ? (
          <TasksBoardView
            tasks={visibleTasks}
            projects={projects}
            nowMs={referenceNowMs}
            onChangeStatus={(id, status) => void setTaskStatus(id, status)}
            onToggleComplete={(id) => void toggleTaskCompletion(id)}
            onEditTask={openEditModal}
            onAddTaskInStatus={(status) => openCreateModal(status)}
          />
        ) : (
          <TasksCalendarView
            tasks={tasks}
            nowMs={referenceNowMs}
            onSelectTask={openEditModal}
          />
        )}
      </div>

      {/* Create / Edit Task Modal */}
      <TaskEditorModal
        open={modalOpen}
        editingTask={editingTask}
        projects={projects}
        defaultStatus={defaultModalStatus}
        defaultProjectId={selectedProjectId}
        defaultDueIso={defaultDueIso}
        onClose={() => setModalOpen(false)}
        onCreate={async (input) => Boolean(await createTask(input))}
        onUpdate={async (id, input) => Boolean(await updateTask(id, input))}
        getLatestError={() => useTasksStore.getState().error}
        onAddSubtask={async (taskId, title) => {
          await addSubtask(taskId, title);
        }}
        onToggleSubtask={async (taskId, subtaskId) => {
          await toggleSubtask(taskId, subtaskId);
        }}
        onDeleteSubtask={async (taskId, subtaskId) => {
          await deleteSubtask(taskId, subtaskId);
        }}
        onRequestDelete={requestDelete}
      />

      {/* Delete confirmation dialog */}
      {confirmDeleteTask ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="tasks-delete-dialog-title"
          aria-describedby="tasks-delete-dialog-desc"
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/75 p-4"
        >
          <div className="w-full max-w-sm rounded-lg border border-border-strong bg-surface-elevated p-5 shadow-elevated">
            <h4 id="tasks-delete-dialog-title" className="text-sm font-semibold text-text-primary">
              Delete task?
            </h4>
            <p
              id="tasks-delete-dialog-desc"
              className="mt-1.5 text-xs leading-relaxed text-text-secondary"
            >
              &ldquo;{confirmDeleteTask.title}&rdquo; will be permanently removed
              {isSqlitePersistence()
                ? ' from local storage.'
                : ' from this in-memory preview session.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                autoFocus
                onClick={() => setConfirmDeleteTask(null)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  await deleteTask(confirmDeleteTask.id);
                  setConfirmDeleteTask(null);
                }}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Delete task</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
