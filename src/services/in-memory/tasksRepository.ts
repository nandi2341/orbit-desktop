import type {
  CreateTaskInput,
  EntityId,
  Task,
  TaskFilter,
  TaskPriority,
  TaskStatus,
  UpdateTaskInput,
} from '../../types/index.ts';
import { notFoundError, validationError } from '../errors.ts';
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
const VALID_STATUSES = new Set<TaskStatus>(['todo', 'in_progress', 'done']);
const VALID_PRIORITIES = new Set<TaskPriority>(['low', 'medium', 'high']);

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

export function createInMemoryTasksRepository(
  options: InMemoryAdapterOptions = {},
): TasksRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const store = new Map<EntityId, Task>();

  return {
    async list(filter?: TaskFilter): Promise<Task[]> {
      const searchTerm = filter?.search?.trim().toLowerCase();

      const items = Array.from(store.values()).filter((task) => {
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

      items.sort((a, b) => {
        const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        if (timeDiff !== 0) return timeDiff;
        return a.id.localeCompare(b.id);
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
  };
}
