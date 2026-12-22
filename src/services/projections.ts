import type { Task, TaskDeadlineProjection } from '../types/index.ts';

/**
 * Projects task deadlines as read-only calendar items from the canonical Tasks list.
 * Enforces the domain integrity rule in docs/database-schema.md:
 * Calendar references Tasks instead of duplicating task records.
 */
export function projectTaskDeadlines(tasks: readonly Task[]): TaskDeadlineProjection[] {
  return tasks
    .filter((task): task is Task & { dueAt: string } => task.dueAt !== null)
    .map((task) => ({
      taskId: task.id,
      title: task.title,
      dueAt: task.dueAt,
      status: task.status,
      priority: task.priority,
    }))
    .sort((a, b) => {
      const timeDiff = Date.parse(a.dueAt) - Date.parse(b.dueAt);
      if (timeDiff !== 0) return timeDiff;
      return a.taskId.localeCompare(b.taskId);
    });
}
