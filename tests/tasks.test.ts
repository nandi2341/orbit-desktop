import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCalendarMonthGrid,
  computeTaskSummary,
  filterAndSortTasks,
  formatTaskDueLabel,
  fromLocalDateTimeParts,
  reorderListByIds,
  runTaskEditorSave,
  toLocalDateTimeParts,
} from '../src/features/tasks/tasksHelpers.ts';
import { TASKS_PREVIEW_SEED } from '../src/features/tasks/tasksPreviewData.ts';
import {
  createInMemoryServiceRegistry,
  createInMemoryTasksRepository,
  projectTaskDeadlines,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';
import type { Task } from '../src/types/index.ts';

function resetTasksState() {
  resetServices();
  useTasksStore.setState({
    tasks: [],
    projects: [],
    activeTab: 'today',
    viewMode: 'list',
    selectedProjectId: null,
    filterPriority: 'all',
    filterStatus: 'all',
    searchQuery: '',
    sortBy: 'manual',
    loading: false,
    initialized: false,
    error: null,
  });
}

describe('tasks helpers', () => {
  const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();

  it('computes today summary stats and overdue counts accurately', () => {
    const sampleTasks: Task[] = [
      {
        id: 't1',
        title: 'Today done',
        description: '',
        status: 'done',
        priority: 'low',
        projectId: 'p1',
        dueAt: new Date(2026, 11, 27, 9, 0, 0, 0).toISOString(),
        completedAt: new Date(2026, 11, 27, 8, 30, 0, 0).toISOString(),
        subtasks: [],
        sortOrder: 0,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 't2',
        title: 'Today overdue',
        description: '',
        status: 'todo',
        priority: 'high',
        projectId: 'p1',
        dueAt: new Date(2026, 11, 27, 10, 0, 0, 0).toISOString(),
        completedAt: null,
        subtasks: [],
        sortOrder: 1,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 't3',
        title: 'Today later',
        description: '',
        status: 'in_progress',
        priority: 'medium',
        projectId: 'p2',
        dueAt: new Date(2026, 11, 27, 16, 30, 0, 0).toISOString(),
        completedAt: null,
        subtasks: [],
        sortOrder: 2,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 't4',
        title: 'Yesterday overdue',
        description: '',
        status: 'todo',
        priority: 'high',
        projectId: null,
        dueAt: new Date(2026, 11, 26, 18, 0, 0, 0).toISOString(),
        completedAt: null,
        subtasks: [],
        sortOrder: 3,
        createdAt: '',
        updatedAt: '',
      },
    ];

    expect(computeTaskSummary(sampleTasks, fixedNow)).toEqual({
      todayTotal: 3,
      todayCompleted: 1,
      todayRemaining: 2,
      overdueCount: 2,
      completionPercent: 33,
    });

    expect(formatTaskDueLabel(sampleTasks[1].dueAt, fixedNow)).toBe('10:00');
    expect(formatTaskDueLabel(null, fixedNow)).toBe('No date');

    const byPriority = filterAndSortTasks(sampleTasks, {
      activeTab: 'today',
      selectedProjectId: null,
      filterPriority: 'all',
      filterStatus: 'all',
      searchQuery: '',
      sortBy: 'priority',
      projects: [],
      nowMs: fixedNow,
    });
    expect(byPriority.map((t) => t.id)).toEqual(['t2', 't3', 't1']);

    const overdueOnly = filterAndSortTasks(sampleTasks, {
      activeTab: 'overdue',
      selectedProjectId: null,
      filterPriority: 'all',
      filterStatus: 'all',
      searchQuery: '',
      sortBy: 'due_date',
      projects: [],
      nowMs: fixedNow,
    });
    expect(overdueOnly.map((t) => t.id)).toEqual(['t4', 't2']);
  });

  it('converts local date/time parts, builds 42-cell month grid, and reorders IDs cleanly', () => {
    const iso = fromLocalDateTimeParts('2026-12-27', '14:30');
    expect(iso).not.toBeNull();
    expect(toLocalDateTimeParts(iso)).toEqual({ date: '2026-12-27', time: '14:30' });
    expect(fromLocalDateTimeParts('', '10:00')).toBeNull();

    const grid = buildCalendarMonthGrid(2026, 11);
    expect(grid).toHaveLength(42);
    expect(grid.filter((cell) => cell.inCurrentMonth)).toHaveLength(31);

    expect(reorderListByIds(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b']);
    expect(reorderListByIds(['a', 'b', 'c'], 'a', 'missing')).toEqual(['a', 'b', 'c']);
  });
});

describe('tasks repository extensions and store lifecycle', () => {
  afterEach(() => {
    resetTasksState();
  });

  it('supports projects, subtasks CRUD, reorder, and conflict/not-found errors', async () => {
    const repo = createInMemoryTasksRepository();
    const project = await repo.createProject({ name: 'ORBIT', color: 'accent' });
    expect(project.name).toBe('ORBIT');

    await expect(repo.createProject({ name: 'orbit' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const t1 = await repo.create({ title: 'First', projectId: project.id });
    const t2 = await repo.create({ title: 'Second' });

    const withSub = await repo.addSubtask(t1.id, 'Draft outline');
    expect(withSub.subtasks).toHaveLength(1);
    const subId = withSub.subtasks[0].id;

    const toggled = await repo.toggleSubtask(t1.id, subId);
    expect(toggled.subtasks[0].completed).toBe(true);

    const deletedSub = await repo.deleteSubtask(t1.id, subId);
    expect(deletedSub.subtasks).toHaveLength(0);

    await expect(repo.deleteSubtask(t1.id, 'missing-sub')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const reordered = await repo.reorder([t2.id, t1.id]);
    expect(reordered.map((t) => t.id)).toEqual([t2.id, t1.id]);
  });

  it('seeds preview data once, updates completion/subtasks/order, and projects deadlines cleanly', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = new Date(2026, 11, 27, 13, 0, 0, 0).getTime();

    await useTasksStore.getState().load(TASKS_PREVIEW_SEED, fixedNow);
    const state = useTasksStore.getState();
    expect(state.projects).toHaveLength(4);
    expect(state.tasks).toHaveLength(9);

    const summary = computeTaskSummary(state.tasks, fixedNow);
    expect(summary.todayTotal).toBe(6);
    expect(summary.todayCompleted).toBe(2);
    expect(summary.todayRemaining).toBe(4);
    expect(summary.completionPercent).toBe(33);

    // Deadlines project directly from canonical tasks without duplicating records
    const deadlines = projectTaskDeadlines(state.tasks);
    expect(deadlines).toHaveLength(9);

    // Create, toggle complete, duplicate, add subtask, delete
    const created = await useTasksStore.getState().createTask({
      title: 'Verify Tasks store',
      priority: 'high',
      dueAt: new Date(2026, 11, 27, 17, 0, 0, 0).toISOString(),
    });
    expect(created).not.toBeNull();

    await useTasksStore.getState().toggleTaskCompletion(created!.id);
    expect(
      useTasksStore.getState().tasks.find((t) => t.id === created!.id)?.status,
    ).toBe('done');

    await useTasksStore.getState().addSubtask(created!.id, 'Check edge cases');
    expect(
      useTasksStore.getState().tasks.find((t) => t.id === created!.id)?.subtasks,
    ).toHaveLength(1);

    const duplicate = await useTasksStore.getState().duplicateTask(created!.id);
    expect(duplicate).not.toBeNull();
    expect(duplicate!.title).toBe('Verify Tasks store (Copy)');

    const removed = await useTasksStore.getState().deleteTask(created!.id);
    expect(removed).toBe(true);
    expect(useTasksStore.getState().tasks.some((t) => t.id === created!.id)).toBe(false);
  });

  it('closes TaskEditorModal only when save succeeds and preserves error message on failure (FE-C3)', async () => {
    setServices(createInMemoryServiceRegistry());

    const successOutcome = await runTaskEditorSave(
      async () => Boolean(await useTasksStore.getState().createTask({ title: 'Valid Task' })),
      () => useTasksStore.getState().error,
    );
    expect(successOutcome).toEqual({ shouldClose: true, errorMessage: null });

    const failureOutcome = await runTaskEditorSave(
      async () =>
        Boolean(await useTasksStore.getState().updateTask('missing-task-id', { title: 'Updated' })),
      () => useTasksStore.getState().error,
    );
    expect(failureOutcome.shouldClose).toBe(false);
    expect(failureOutcome.errorMessage).toBe(useTasksStore.getState().error);
    expect(failureOutcome.errorMessage).toContain('missing-task-id');

    const thrownOutcome = await runTaskEditorSave(async () => {
      throw new Error('Disk write failed.');
    });
    expect(thrownOutcome).toEqual({
      shouldClose: false,
      errorMessage: 'Disk write failed.',
    });
  });
});
