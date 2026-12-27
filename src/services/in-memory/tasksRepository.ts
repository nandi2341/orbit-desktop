import type {
  CreateTaskInput,
  CreateTaskProjectInput,
  EntityId,
  Subtask,
  Task,
  TaskAccentTone,
  TaskFilter,
  TaskPriority,
  TaskProject,
  TaskStatus,
  UpdateTaskInput,
} from '../../types/index.ts';
import { conflictError, notFoundError, validationError } from '../errors.ts';
import type { TasksRepository } from '../repositories.ts';
import {
  assertIsoTimestamp,
  cloneValue,
  createSequentialIdGenerator,
  defaultClock,
  normalizeStringField,
  requireNonEmptyString,
  validateOptionalNullableString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

const ENTITY = 'Task';
const PROJECT_ENTITY = 'TaskProject';
const SUBTASK_ENTITY = 'Subtask';
const VALID_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);
const VALID_TONES = new Set<TaskAccentTone>(['accent', 'secondary', 'ready', 'warning']);

function assertStatus(value: TaskStatus): TaskStatus {
  if (!VALID_STATUSES.has(value)) {
    throw validationError(ENTITY, 'status', `Invalid task status "${String(value)}".`);
  }
  return value;
}

function assertPriority(value: TaskPriority): TaskPriority {
  if (!VALID_PRIORITIES.has(value)) {
    throw validationError(ENTITY, 'priority', `Invalid task priority "${String(value)}".`);
  }
  return value;
}

function normalizeTone(value: TaskAccentTone | undefined): TaskAccentTone {
  return value && VALID_TONES.has(value) ? value : 'accent';
}

export function createInMemoryTasksRepository(
  options: InMemoryAdapterOptions = {},
): TasksRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const store = new Map<EntityId, Task>();
  const projects = new Map<EntityId, TaskProject>();

  function getSortedTasks(): Task[] {
    return Array.from(store.values()).sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      if (timeDiff !== 0) return timeDiff;
      return a.id.localeCompare(b.id);
    });
  }

  return {
    async list(filter?: TaskFilter): Promise<Task[]> {
      const searchTerm = filter?.search?.trim().toLowerCase();

      const items = getSortedTasks().filter((task) => {
        if (filter?.status !== undefined && task.status !== filter.status) {
          return false;
        }
        if (filter?.priority !== undefined && task.priority !== filter.priority) {
          return false;
        }
        if (filter?.projectId !== undefined && task.projectId !== filter.projectId) {
          return false;
        }
        if (filter?.hasDueDate !== undefined && (task.dueAt !== null) !== filter.hasDueDate) {
          return false;
        }
        if (searchTerm) {
          const matchesTitle = task.title.toLowerCase().includes(searchTerm);
          const matchesDesc = task.description.toLowerCase().includes(searchTerm);
          if (!matchesTitle && !matchesDesc) return false;
        }
        return true;
      });

      return items.map(cloneValue);
    },

    async getById(id: EntityId): Promise<Task | null> {
      const task = store.get(id);
      return task ? cloneValue(task) : null;
    },

    async create(input: CreateTaskInput): Promise<Task> {
      const title = requireNonEmptyString(ENTITY, 'title', input.title);
      const description = normalizeStringField(ENTITY, 'description', input.description, '');
      const status = assertStatus(input.status ?? 'todo');
      const priority = assertPriority(input.priority ?? 'medium');
      const projectId =
        validateOptionalNullableString(ENTITY, 'projectId', input.projectId) ?? null;
      const dueAt =
        input.dueAt !== undefined && input.dueAt !== null
          ? assertIsoTimestamp(ENTITY, 'dueAt', input.dueAt)
          : null;
      const timestamp = now();
      const nextSortOrder =
        typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
          ? input.sortOrder
          : store.size;

      const task: Task = {
        id: generateId('task'),
        title,
        description,
        status,
        priority,
        projectId,
        dueAt,
        completedAt: status === 'done' ? timestamp : null,
        subtasks: [],
        sortOrder: nextSortOrder,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.set(task.id, task);
      return cloneValue(task);
    },

    async update(id: EntityId, input: UpdateTaskInput): Promise<Task> {
      const existing = store.get(id);
      if (!existing) throw notFoundError(ENTITY, id);

      const nextStatus = input.status !== undefined ? assertStatus(input.status) : existing.status;
      const timestamp = now();

      let nextCompletedAt = existing.completedAt;
      if (nextStatus === 'done' && existing.status !== 'done') {
        nextCompletedAt = timestamp;
      } else if (nextStatus !== 'done' && existing.status === 'done') {
        nextCompletedAt = null;
      }

      const updated: Task = {
        ...existing,
        title:
          input.title !== undefined
            ? requireNonEmptyString(ENTITY, 'title', input.title)
            : existing.title,
        description:
          input.description !== undefined
            ? normalizeStringField(ENTITY, 'description', input.description)
            : existing.description,
        status: nextStatus,
        priority:
          input.priority !== undefined ? assertPriority(input.priority) : existing.priority,
        projectId:
          input.projectId !== undefined
            ? (validateOptionalNullableString(ENTITY, 'projectId', input.projectId) ?? null)
            : existing.projectId,
        dueAt:
          input.dueAt !== undefined
            ? input.dueAt === null
              ? null
              : assertIsoTimestamp(ENTITY, 'dueAt', input.dueAt)
            : existing.dueAt,
        sortOrder:
          typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
            ? input.sortOrder
            : existing.sortOrder,
        completedAt: nextCompletedAt,
        updatedAt: timestamp,
      };

      store.set(id, updated);
      return cloneValue(updated);
    },

    async delete(id: EntityId): Promise<void> {
      if (!store.delete(id)) {
        throw notFoundError(ENTITY, id);
      }
    },

    async listProjects(): Promise<TaskProject[]> {
      return Array.from(projects.values())
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map(cloneValue);
    },

    async createProject(input: CreateTaskProjectInput): Promise<TaskProject> {
      const name = requireNonEmptyString(PROJECT_ENTITY, 'name', input.name);
      const duplicate = Array.from(projects.values()).find(
        (project) => project.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) {
        throw conflictError(PROJECT_ENTITY, `Project "${name}" already exists.`, duplicate.id);
      }

      const timestamp = now();
      const project: TaskProject = {
        id: generateId('project'),
        name,
        sortOrder: projects.size,
        color: normalizeTone(input.color),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      projects.set(project.id, project);
      return cloneValue(project);
    },

    async addSubtask(taskId: EntityId, title: string, completed = false): Promise<Task> {
      const existing = store.get(taskId);
      if (!existing) throw notFoundError(ENTITY, taskId);

      const cleanTitle = requireNonEmptyString(SUBTASK_ENTITY, 'title', title);
      const timestamp = now();
      const subtask: Subtask = {
        id: generateId('subtask'),
        taskId,
        title: cleanTitle,
        completed: Boolean(completed),
        sortOrder: existing.subtasks.length,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      const updated: Task = {
        ...existing,
        subtasks: [...existing.subtasks, subtask],
        updatedAt: timestamp,
      };
      store.set(taskId, updated);
      return cloneValue(updated);
    },

    async toggleSubtask(taskId: EntityId, subtaskId: EntityId): Promise<Task> {
      const existing = store.get(taskId);
      if (!existing) throw notFoundError(ENTITY, taskId);

      const index = existing.subtasks.findIndex((item) => item.id === subtaskId);
      if (index === -1) throw notFoundError(SUBTASK_ENTITY, subtaskId);

      const timestamp = now();
      const nextSubtasks = existing.subtasks.map((item) =>
        item.id === subtaskId
          ? { ...item, completed: !item.completed, updatedAt: timestamp }
          : item,
      );

      const updated: Task = {
        ...existing,
        subtasks: nextSubtasks,
        updatedAt: timestamp,
      };
      store.set(taskId, updated);
      return cloneValue(updated);
    },

    async deleteSubtask(taskId: EntityId, subtaskId: EntityId): Promise<Task> {
      const existing = store.get(taskId);
      if (!existing) throw notFoundError(ENTITY, taskId);

      const nextSubtasks = existing.subtasks
        .filter((item) => item.id !== subtaskId)
        .map((item, idx) => ({ ...item, sortOrder: idx }));
      if (nextSubtasks.length === existing.subtasks.length) {
        throw notFoundError(SUBTASK_ENTITY, subtaskId);
      }

      const updated: Task = {
        ...existing,
        subtasks: nextSubtasks,
        updatedAt: now(),
      };
      store.set(taskId, updated);
      return cloneValue(updated);
    },

    async reorder(orderedIds: readonly EntityId[]): Promise<Task[]> {
      const rank = new Map<EntityId, number>();
      orderedIds.forEach((id, index) => {
        if (!rank.has(id)) rank.set(id, index);
      });

      const current = getSortedTasks();
      let nextFallback = orderedIds.length;
      const reordered = current.map((task) => {
        const nextOrder = rank.has(task.id) ? rank.get(task.id)! : nextFallback++;
        const updated: Task = { ...task, sortOrder: nextOrder };
        store.set(task.id, updated);
        return updated;
      });

      reordered.sort((a, b) => a.sortOrder - b.sortOrder);
      return reordered.map(cloneValue);
    },
  };
}
