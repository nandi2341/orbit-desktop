import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import type {
  CreateTaskInput,
  CreateTaskProjectInput,
  EntityId,
  IsoTimestamp,
  Task,
  TaskPriority,
  TaskProject,
  TaskStatus,
  UpdateTaskInput,
} from '../types/index.ts';

export type TasksTab = 'all' | 'today' | 'upcoming' | 'overdue' | 'completed';
export type TasksViewMode = 'list' | 'board' | 'calendar';
export type TasksSortOrder = 'manual' | 'due_date' | 'priority' | 'title';

export interface TasksSeedSubtask {
  title: string;
  completed?: boolean;
}

export interface TasksSeedTask {
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  projectName: string | null;
  /** Offset in days from referenceNowMs (0 = today, -1 = yesterday, 2 = +2 days). */
  dueDayOffset?: number;
  /** Local hour (0–23) and minute (0–59) when dueDayOffset is provided. */
  dueHour?: number;
  dueMinute?: number;
  subtasks?: readonly TasksSeedSubtask[];
}

export interface TasksSeedData {
  projects: readonly CreateTaskProjectInput[];
  tasks: readonly TasksSeedTask[];
}

interface TasksState {
  tasks: Task[];
  projects: TaskProject[];
  activeTab: TasksTab;
  viewMode: TasksViewMode;
  selectedProjectId: EntityId | null;
  filterPriority: TaskPriority | 'all';
  filterStatus: TaskStatus | 'all';
  searchQuery: string;
  sortBy: TasksSortOrder;
  loading: boolean;
  initialized: boolean;
  error: string | null;

  load: (seed?: TasksSeedData, referenceNowMs?: number) => Promise<void>;
  setActiveTab: (tab: TasksTab) => void;
  setViewMode: (mode: TasksViewMode) => void;
  setSelectedProjectId: (projectId: EntityId | null) => void;
  setFilterPriority: (priority: TaskPriority | 'all') => void;
  setFilterStatus: (status: TaskStatus | 'all') => void;
  setSearchQuery: (query: string) => void;
  setSortBy: (sort: TasksSortOrder) => void;
  clearFilters: () => void;
  clearError: () => void;

  createTask: (input: CreateTaskInput) => Promise<Task | null>;
  updateTask: (id: EntityId, input: UpdateTaskInput) => Promise<Task | null>;
  toggleTaskCompletion: (id: EntityId) => Promise<Task | null>;
  setTaskStatus: (id: EntityId, status: TaskStatus) => Promise<Task | null>;
  duplicateTask: (id: EntityId) => Promise<Task | null>;
  deleteTask: (id: EntityId) => Promise<boolean>;
  reorderTasks: (orderedIds: readonly EntityId[]) => Promise<void>;

  addSubtask: (taskId: EntityId, title: string) => Promise<Task | null>;
  toggleSubtask: (taskId: EntityId, subtaskId: EntityId) => Promise<Task | null>;
  deleteSubtask: (taskId: EntityId, subtaskId: EntityId) => Promise<Task | null>;

  createProject: (input: CreateTaskProjectInput) => Promise<TaskProject | null>;
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

function buildDueTimestamp(
  referenceNowMs: number,
  dayOffset: number,
  hour = 12,
  minute = 0,
): IsoTimestamp {
  const date = new Date(referenceNowMs);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function sortProjects(items: TaskProject[]): TaskProject[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

export const useTasksStore = create<TasksState>((set, get) => ({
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

  load: async (seed, referenceNowMs) => {
    const { initialized, loading } = get();
    if (initialized || loading) return;

    set({ loading: true, error: null });
    try {
      const services = getServices();
      const repo = services.tasks;
      const allowSeed = services.persistenceMode !== 'sqlite';
      let [tasks, projects] = await Promise.all([repo.list(), repo.listProjects()]);

      if (allowSeed && tasks.length === 0 && projects.length === 0 && seed) {
        const nowMs = referenceNowMs ?? Date.now();
        const projectIdByName = new Map<string, EntityId>();

        for (const projectInput of seed.projects) {
          const project = await repo.createProject(projectInput);
          projectIdByName.set(project.name.toLowerCase(), project.id);
        }

        for (let i = 0; i < seed.tasks.length; i += 1) {
          const item = seed.tasks[i];
          const projectId = item.projectName
            ? (projectIdByName.get(item.projectName.toLowerCase()) ?? null)
            : null;
          const dueAt =
            item.dueDayOffset !== undefined
              ? buildDueTimestamp(nowMs, item.dueDayOffset, item.dueHour ?? 12, item.dueMinute ?? 0)
              : null;

          const created = await repo.create({
            title: item.title,
            description: item.description ?? '',
            status: item.status,
            priority: item.priority,
            projectId,
            dueAt,
            sortOrder: i,
          });

          if (item.subtasks && item.subtasks.length > 0) {
            for (const sub of item.subtasks) {
              await repo.addSubtask(created.id, sub.title, Boolean(sub.completed));
            }
          }
        }

        [tasks, projects] = await Promise.all([repo.list(), repo.listProjects()]);
      }

      set({
        tasks,
        projects: sortProjects(projects),
        loading: false,
        initialized: true,
      });
    } catch (err) {
      set({
        loading: false,
        initialized: true,
        error: formatErrorMessage(err, 'Failed to load tasks.'),
      });
    }
  },

  setActiveTab: (tab) => set({ activeTab: tab }),
  setViewMode: (mode) => set({ viewMode: mode }),
  setSelectedProjectId: (projectId) => set({ selectedProjectId: projectId }),
  setFilterPriority: (priority) => set({ filterPriority: priority }),
  setFilterStatus: (status) => set({ filterStatus: status }),
  setSearchQuery: (query) => set({ searchQuery: query }),
  setSortBy: (sort) => set({ sortBy: sort }),

  clearFilters: () =>
    set({
      selectedProjectId: null,
      filterPriority: 'all',
      filterStatus: 'all',
      searchQuery: '',
    }),

  clearError: () => set({ error: null }),

  createTask: async (input) => {
    set({ error: null });
    try {
      const created = await getServices().tasks.create(input);
      set((state) => ({
        tasks: [...state.tasks, created].sort((a, b) => a.sortOrder - b.sortOrder),
      }));
      return created;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to create task.') });
      return null;
    }
  },

  updateTask: async (id, input) => {
    set({ error: null });
    try {
      const updated = await getServices().tasks.update(id, input);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === id ? updated : task)),
      }));
      return updated;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to update task.') });
      return null;
    }
  },

  toggleTaskCompletion: async (id) => {
    const existing = get().tasks.find((task) => task.id === id);
    if (!existing) return null;
    const nextStatus: TaskStatus = existing.status === 'done' ? 'todo' : 'done';
    return get().updateTask(id, { status: nextStatus });
  },

  setTaskStatus: async (id, status) => {
    return get().updateTask(id, { status });
  },

  duplicateTask: async (id) => {
    const existing = get().tasks.find((task) => task.id === id);
    if (!existing) return null;

    const repo = getServices().tasks;
    set({ error: null });
    try {
      let created = await repo.create({
        title: `${existing.title} (Copy)`,
        description: existing.description,
        status: existing.status === 'done' ? 'todo' : existing.status,
        priority: existing.priority,
        projectId: existing.projectId,
        dueAt: existing.dueAt,
      });
      for (const sub of existing.subtasks) {
        created = await repo.addSubtask(created.id, sub.title, false);
      }
      set((state) => ({
        tasks: [...state.tasks, created].sort((a, b) => a.sortOrder - b.sortOrder),
      }));
      return created;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to duplicate task.') });
      return null;
    }
  },

  deleteTask: async (id) => {
    set({ error: null });
    try {
      await getServices().tasks.delete(id);
      set((state) => ({
        tasks: state.tasks.filter((task) => task.id !== id),
      }));
      return true;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to delete task.') });
      return false;
    }
  },

  reorderTasks: async (orderedIds) => {
    set({ error: null });
    try {
      const reordered = await getServices().tasks.reorder(orderedIds);
      set({ tasks: reordered });
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to reorder tasks.') });
    }
  },

  addSubtask: async (taskId, title) => {
    set({ error: null });
    try {
      const updated = await getServices().tasks.addSubtask(taskId, title);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === taskId ? updated : task)),
      }));
      return updated;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to add subtask.') });
      return null;
    }
  },

  toggleSubtask: async (taskId, subtaskId) => {
    set({ error: null });
    try {
      const updated = await getServices().tasks.toggleSubtask(taskId, subtaskId);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === taskId ? updated : task)),
      }));
      return updated;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to update subtask.') });
      return null;
    }
  },

  deleteSubtask: async (taskId, subtaskId) => {
    set({ error: null });
    try {
      const updated = await getServices().tasks.deleteSubtask(taskId, subtaskId);
      set((state) => ({
        tasks: state.tasks.map((task) => (task.id === taskId ? updated : task)),
      }));
      return updated;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to delete subtask.') });
      return null;
    }
  },

  createProject: async (input) => {
    set({ error: null });
    try {
      const project = await getServices().tasks.createProject(input);
      set((state) => ({
        projects: sortProjects([...state.projects, project]),
      }));
      return project;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to create project.') });
      return null;
    }
  },
}));
