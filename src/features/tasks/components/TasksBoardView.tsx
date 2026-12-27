import { ArrowLeft, ArrowRight, Check, Clock, ListChecks, Plus } from 'lucide-react';
import type { EntityId, Task, TaskProject, TaskStatus } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  countCompletedSubtasks,
  formatTaskDueLabel,
  getProjectToneStyle,
  isTaskOverdue,
  PRIORITY_META,
  STATUS_META,
} from '../tasksHelpers.ts';

interface TasksBoardViewProps {
  tasks: readonly Task[];
  projects: readonly TaskProject[];
  nowMs: number;
  onChangeStatus: (id: EntityId, status: TaskStatus) => void;
  onToggleComplete: (id: EntityId) => void;
  onEditTask: (task: Task) => void;
  onAddTaskInStatus: (status: TaskStatus) => void;
}

const COLUMNS: readonly TaskStatus[] = ['todo', 'in_progress', 'done'];

export function TasksBoardView({
  tasks,
  projects,
  nowMs,
  onChangeStatus,
  onToggleComplete,
  onEditTask,
  onAddTaskInStatus,
}: TasksBoardViewProps) {
  const projectById = new Map(projects.map((p) => [p.id, p]));

  return (
    <div className="grid grid-cols-1 gap-3.5 p-4 md:grid-cols-3">
      {COLUMNS.map((status, colIndex) => {
        const columnTasks = tasks.filter((task) => task.status === status);
        const meta = STATUS_META[status];
        const prevStatus = colIndex > 0 ? COLUMNS[colIndex - 1] : null;
        const nextStatus = colIndex < COLUMNS.length - 1 ? COLUMNS[colIndex + 1] : null;

        return (
          <section
            key={status}
            aria-label={`${meta.label} column`}
            className="flex min-h-[260px] flex-col rounded-lg border border-border-subtle bg-bg/50 p-3"
          >
            <div className="mb-3 flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2">
                <span className={cn('h-2 w-2 rounded-pill', meta.dotClass)} aria-hidden="true" />
                <h3 className="text-xs font-semibold text-text-primary">{meta.label}</h3>
                <span className="text-[11px] text-text-muted tabular-nums">
                  {columnTasks.length}
                </span>
              </div>

              <button
                type="button"
                onClick={() => onAddTaskInStatus(status)}
                aria-label={`Add task to ${meta.label}`}
                title={`Add to ${meta.label}`}
                className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
              >
                <Plus size={13} strokeWidth={2.1} aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-2">
              {columnTasks.length === 0 ? (
                <div className="flex flex-1 items-center justify-center rounded-md border border-dashed border-border-subtle px-3 py-6 text-center text-[11px] text-text-muted">
                  No tasks in {meta.label.toLowerCase()}
                </div>
              ) : (
                columnTasks.map((task) => {
                  const isDone = task.status === 'done';
                  const overdue = isTaskOverdue(task, nowMs);
                  const project = task.projectId ? projectById.get(task.projectId) : undefined;
                  const projectTone = getProjectToneStyle(project?.color);
                  const priorityMeta = PRIORITY_META[task.priority];
                  const subtasks = countCompletedSubtasks(task);

                  return (
                    <article
                      key={task.id}
                      className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-surface p-3 shadow-card transition-colors duration-[var(--duration-fast)] hover:border-border-strong"
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isDone}
                          aria-label={`Mark "${task.title}" as ${isDone ? 'not completed' : 'completed'}`}
                          onClick={() => onToggleComplete(task.id)}
                          className={cn(
                            'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                            isDone
                              ? 'border-accent bg-accent text-text-on-accent'
                              : 'border-border-strong bg-bg/60 hover:border-accent-border',
                          )}
                        >
                          {isDone ? <Check size={10} strokeWidth={2.8} aria-hidden="true" /> : null}
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className={cn(
                            'min-w-0 flex-1 text-left text-[13px] leading-snug font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                            isDone
                              ? 'text-text-muted line-through'
                              : 'text-text-primary hover:text-accent',
                          )}
                        >
                          {task.title}
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-sm border px-1.5 py-0.5 font-medium',
                            priorityMeta.badgeClass,
                          )}
                        >
                          {priorityMeta.label}
                        </span>

                        {project ? (
                          <span className="inline-flex items-center gap-1 text-text-secondary">
                            <span
                              className={cn('h-1.5 w-1.5 rounded-pill', projectTone.dot)}
                              aria-hidden="true"
                            />
                            <span className="truncate">{project.name}</span>
                          </span>
                        ) : null}

                        {subtasks.total > 0 ? (
                          <span className="inline-flex items-center gap-1 text-text-muted tabular-nums">
                            <ListChecks size={11} strokeWidth={1.85} aria-hidden="true" />
                            <span>
                              {subtasks.done}/{subtasks.total}
                            </span>
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-[11px] tabular-nums',
                            overdue ? 'font-medium text-danger' : 'text-text-muted',
                          )}
                        >
                          <Clock size={11} strokeWidth={1.85} aria-hidden="true" />
                          <span>{formatTaskDueLabel(task.dueAt, nowMs)}</span>
                        </span>

                        <div className="flex items-center gap-1">
                          {prevStatus ? (
                            <button
                              type="button"
                              onClick={() => onChangeStatus(task.id, prevStatus)}
                              aria-label={`Move "${task.title}" to ${STATUS_META[prevStatus].label}`}
                              title={`Move to ${STATUS_META[prevStatus].label}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
                            >
                              <ArrowLeft size={12} strokeWidth={2} aria-hidden="true" />
                            </button>
                          ) : null}
                          {nextStatus ? (
                            <button
                              type="button"
                              onClick={() => onChangeStatus(task.id, nextStatus)}
                              aria-label={`Move "${task.title}" to ${STATUS_META[nextStatus].label}`}
                              title={`Move to ${STATUS_META[nextStatus].label}`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
                            >
                              <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
