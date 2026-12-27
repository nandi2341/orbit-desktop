import type {
  CreateTaskInput,
  CreateTaskProjectInput,
  EntityId,
  Task,
  TaskFilter,
  TaskProject,
  UpdateTaskInput,
} from '../../types/index.ts';
import type { TasksRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(invoker: IpcInvoker, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteTasksRepository(invoker: IpcInvoker): TasksRepository {
  return {
    list: (filter?: TaskFilter) =>
      call<Task[]>(invoker, 'tasks_list', { filter: filter ?? null }),

    getById: (id: EntityId) =>
      call<Task | null>(invoker, 'tasks_get', { id }),

    create: (input: CreateTaskInput) =>
      call<Task>(invoker, 'tasks_create', { input }),

    update: (id: EntityId, input: UpdateTaskInput) =>
      call<Task>(invoker, 'tasks_update', { id, input }),

    delete: (id: EntityId) =>
      call<void>(invoker, 'tasks_delete', { id }),

    listProjects: () =>
      call<TaskProject[]>(invoker, 'tasks_list_projects'),

    createProject: (input: CreateTaskProjectInput) =>
      call<TaskProject>(invoker, 'tasks_create_project', { input }),

    addSubtask: (taskId: EntityId, title: string, completed = false) =>
      call<Task>(invoker, 'tasks_add_subtask', { taskId, title, completed }),

    toggleSubtask: (taskId: EntityId, subtaskId: EntityId) =>
      call<Task>(invoker, 'tasks_toggle_subtask', { taskId, subtaskId }),

    deleteSubtask: (taskId: EntityId, subtaskId: EntityId) =>
      call<Task>(invoker, 'tasks_delete_subtask', { taskId, subtaskId }),

    reorder: (orderedIds: readonly EntityId[]) =>
      call<Task[]>(invoker, 'tasks_reorder', { orderedIds: [...orderedIds] }),
  };
}
