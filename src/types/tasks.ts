import type { EntityId, EntityTimestamps, IsoTimestamp } from './common.ts';

export type TaskStatus = 'todo' | 'in_progress' | 'done';

export type TaskPriority = 'low' | 'medium' | 'high';

export type TaskAccentTone = 'accent' | 'secondary' | 'ready' | 'warning';

export interface TaskProject extends EntityTimestamps {
  id: EntityId;
  name: string;
  sortOrder: number;
  color?: TaskAccentTone;
}

export interface CreateTaskProjectInput {
  name: string;
  color?: TaskAccentTone;
}

export interface Subtask extends EntityTimestamps {
  id: EntityId;
  taskId: EntityId;
  title: string;
  completed: boolean;
  sortOrder: number;
}

export interface Task extends EntityTimestamps {
  id: EntityId;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  projectId: EntityId | null;
  dueAt: IsoTimestamp | null;
  completedAt: IsoTimestamp | null;
  subtasks: Subtask[];
  sortOrder: number;
}

export interface CreateTaskInput {
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  projectId?: EntityId | null;
  dueAt?: IsoTimestamp | null;
  sortOrder?: number;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  projectId?: EntityId | null;
  dueAt?: IsoTimestamp | null;
  sortOrder?: number;
}

export interface TaskFilter {
  status?: TaskStatus;
  priority?: TaskPriority;
  projectId?: EntityId | null;
  hasDueDate?: boolean;
  search?: string;
}
