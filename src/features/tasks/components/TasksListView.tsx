import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  CircleDashed,
  Clock,
  Copy,
  GripVertical,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { EntityId, Task, TaskProject, TaskStatus } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  countCompletedSubtasks,
  formatTaskDueLabel,
  getProjectToneStyle,
  isTaskOverdue,
  PRIORITY_META,
  reorderListByIds,
  STATUS_META,
} from '../tasksHelpers.ts';

interface TasksListViewProps {
  tasks: readonly Task[];
  projects: readonly TaskProject[];
  canReorder: boolean;
  hasActiveFilters: boolean;
  nowMs: number;
  onToggleComplete: (id: EntityId) => void;
  onChangeStatus: (id: EntityId, status: TaskStatus) => void;
  onEditTask: (task: Task) => void;
  onDuplicateTask: (id: EntityId) => void;
  onRequestDelete: (task: Task) => void;
  onReorder: (orderedIds: readonly EntityId[]) => void;
  onQuickAdd: (title: string) => Promise<void>;
  onClearFilters: () => void;
  onOpenCreateModal: () => void;
}

const STATUS_OPTIONS: readonly TaskStatus[] = ['todo', 'in_progress', 'done'];

function StatusIcon({ status }: { status: TaskStatus }) {
  if (status === 'done') {
    return <CheckCircle2 size={14} strokeWidth={2} className="text-ready" aria-hidden="true" />;
  }
  if (status === 'in_progress') {
    return <CircleDashed size={14} strokeWidth={2} className="text-accent" aria-hidden="true" />;
  }
  return <Circle size={14} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />;
}

export function TasksListView({
  tasks,
  projects,
  canReorder,
  hasActiveFilters,
  nowMs,
  onToggleComplete,
  onChangeStatus,
  onEditTask,
  onDuplicateTask,
  onRequestDelete,
  onReorder,
  onQuickAdd,
  onClearFilters,
  onOpenCreateModal,
}: TasksListViewProps) {
  const [quickTitle, setQuickTitle] = useState('');
  const [openStatusTaskId, setOpenStatusTaskId] = useState<EntityId | null>(null);
  const [openMoreTaskId, setOpenMoreTaskId] = useState<EntityId | null>(null);
  const [draggedId, setDraggedId] = useState<EntityId | null>(null);
  const [dragOverId, setDragOverId] = useState<EntityId | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const projectById = new Map(projects.map((p) => [p.id, p]));

  useEffect(() => {
    if (!openStatusTaskId && !openMoreTaskId) return;
    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpenStatusTaskId(null);
        setOpenMoreTaskId(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpenStatusTaskId(null);
        setOpenMoreTaskId(null);
      }
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openStatusTaskId, openMoreTaskId]);

  async function handleQuickSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = quickTitle.trim();
    if (!trimmed) return;
    await onQuickAdd(trimmed);
    setQuickTitle('');
  }

  function moveByOffset(taskId: EntityId, offset: -1 | 1) {
    const ids = tasks.map((t) => t.id);
    const index = ids.indexOf(taskId);
    const targetIndex = index + offset;
    if (index === -1 || targetIndex < 0 || targetIndex >= ids.length) return;
    onReorder(reorderListByIds(ids, taskId, ids[targetIndex]));
  }

  return (
    <div ref={containerRef} className="flex flex-col">
      {/* Column headers */}
      <div className="hidden grid-cols-[minmax(220px,1fr)_130px_96px_96px_138px_40px] items-center gap-3 border-b border-border-subtle px-5 py-2.5 text-[11px] font-medium text-text-muted md:grid">
        <span className="pl-11">Task name</span>
        <span>Project</span>
        <span>Priority</span>
        <span>Due date</span>
        <span>Status</span>
        <span className="sr-only">Actions</span>
      </div>

      {/* Empty state */}
      {tasks.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-12 text-center">
          <p className="text-sm font-medium text-text-primary">
            {hasActiveFilters ? 'No tasks match your current filters' : 'No tasks here yet'}
          </p>
          <p className="max-w-sm text-xs text-text-muted">
            {hasActiveFilters
              ? 'Try clearing search or filter options to see more tasks.'
              : 'Use quick add below or click Add task to plan your work in this local preview.'}
          </p>
          {hasActiveFilters ? (
            <Button variant="secondary" size="sm" onClick={onClearFilters}>
              Clear filters
            </Button>
          ) : (
            <Button variant="secondary" size="sm" onClick={onOpenCreateModal}>
              <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>Add task</span>
            </Button>
          )}
        </div>
      ) : (
        <ul role="list" aria-label="Tasks list" className="m-0 flex list-none flex-col p-0">
          {tasks.map((task, idx) => {
            const isDone = task.status === 'done';
            const overdue = isTaskOverdue(task, nowMs);
            const project = task.projectId ? projectById.get(task.projectId) : undefined;
            const projectTone = getProjectToneStyle(project?.color);
            const priorityMeta = PRIORITY_META[task.priority];
            const statusMeta = STATUS_META[task.status];
            const subtaskCounts = countCompletedSubtasks(task);
            const dueLabel = formatTaskDueLabel(task.dueAt, nowMs);
            const isFirst = idx === 0;
            const isLast = idx === tasks.length - 1;

            return (
              <li
                key={task.id}
                draggable={canReorder}
                onDragStart={() => {
                  if (canReorder) setDraggedId(task.id);
                }}
                onDragOver={(event) => {
                  if (canReorder && draggedId && draggedId !== task.id) {
                    event.preventDefault();
                    setDragOverId(task.id);
                  }
                }}
                onDragLeave={() => {
                  if (dragOverId === task.id) setDragOverId(null);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (canReorder && draggedId && draggedId !== task.id) {
                    onReorder(
                      reorderListByIds(
                        tasks.map((t) => t.id),
                        draggedId,
                        task.id,
                      ),
                    );
                  }
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDragOverId(null);
                }}
                className={cn(
                  'group relative grid grid-cols-1 items-center gap-2 border-b border-border-subtle px-5 py-3 transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover/70 md:grid-cols-[minmax(220px,1fr)_130px_96px_96px_138px_40px] md:gap-3',
                  draggedId === task.id && 'opacity-50',
                  dragOverId === task.id && 'bg-accent-soft/50',
                )}
              >
                {/* Task name cell */}
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'inline-flex h-5 w-4 shrink-0 items-center justify-center text-text-muted/60',
                      canReorder ? 'cursor-grab active:cursor-grabbing' : 'opacity-30',
                    )}
                    title={canReorder ? 'Drag to reorder' : 'Switch sort to Manual to reorder'}
                    aria-hidden="true"
                  >
                    <GripVertical size={13} strokeWidth={1.8} />
                  </span>

                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={isDone}
                    aria-label={`Mark "${task.title}" as ${isDone ? 'not completed' : 'completed'}`}
                    onClick={() => onToggleComplete(task.id)}
                    className={cn(
                      'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isDone
                        ? 'border-accent bg-accent text-text-on-accent'
                        : 'border-border-strong bg-bg/60 hover:border-accent-border',
                    )}
                  >
                    {isDone ? <Check size={11} strokeWidth={2.8} aria-hidden="true" /> : null}
                  </button>

                  <button
                    type="button"
                    onClick={() => onEditTask(task)}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <span
                      className={cn(
                        'truncate text-[13.5px] font-medium transition-colors',
                        isDone
                          ? 'text-text-muted line-through'
                          : task.status === 'in_progress'
                            ? 'text-accent hover:text-accent-hover'
                            : 'text-text-primary hover:text-accent',
                      )}
                    >
                      {task.title}
                    </span>

                    {subtaskCounts.total > 0 ? (
                      <span
                        className="inline-flex shrink-0 items-center gap-1 text-[11px] text-text-muted tabular-nums"
                        title={`${subtaskCounts.done} of ${subtaskCounts.total} subtasks completed`}
                      >
                        <ListChecks size={12} strokeWidth={1.85} aria-hidden="true" />
                        <span>
                          {subtaskCounts.done}/{subtaskCounts.total}
                        </span>
                      </span>
                    ) : null}
                  </button>
                </div>

                {/* Metadata row on mobile / cells on desktop */}
                <div className="flex flex-wrap items-center gap-3 pl-11 md:contents">
                  {/* Project */}
                  <div className="flex min-w-0 items-center gap-1.5 text-xs">
                    {project ? (
                      <>
                        <span
                          className={cn('h-1.5 w-1.5 shrink-0 rounded-pill', projectTone.dot)}
                          aria-hidden="true"
                        />
                        <span className="truncate text-text-secondary">{project.name}</span>
                      </>
                    ) : (
                      <span className="text-text-muted">—</span>
                    )}
                  </div>

                  {/* Priority */}
                  <div>
                    <span
                      className={cn(
                        'inline-flex items-center rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                        priorityMeta.badgeClass,
                      )}
                    >
                      {priorityMeta.label}
                    </span>
                  </div>

                  {/* Due date */}
                  <div
                    className={cn(
                      'inline-flex items-center gap-1.5 text-xs tabular-nums',
                      overdue ? 'font-medium text-danger' : 'text-text-muted',
                    )}
                  >
                    <Clock size={12} strokeWidth={1.85} aria-hidden="true" />
                    <span className="whitespace-nowrap">{dueLabel}</span>
                  </div>

                  {/* Status dropdown */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMoreTaskId(null);
                        setOpenStatusTaskId((prev) => (prev === task.id ? null : task.id));
                      }}
                      aria-expanded={openStatusTaskId === task.id}
                      aria-haspopup="menu"
                      aria-label={`Change status for ${task.title}`}
                      className={cn(
                        'inline-flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs font-medium transition-colors duration-[var(--duration-fast)] hover:bg-surface-elevated focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                        statusMeta.textClass,
                      )}
                    >
                      <StatusIcon status={task.status} />
                      <span>{statusMeta.label}</span>
                      <ChevronDown size={11} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
                    </button>

                    {openStatusTaskId === task.id ? (
                      <div
                        role="menu"
                        aria-label="Task status options"
                        className="absolute left-0 z-[var(--z-header)] mt-1 w-36 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
                      >
                        {STATUS_OPTIONS.map((option) => {
                          const active = task.status === option;
                          return (
                            <button
                              key={option}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                onChangeStatus(task.id, option);
                                setOpenStatusTaskId(null);
                              }}
                              className={cn(
                                'flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs',
                                active
                                  ? 'bg-accent-soft font-medium text-text-primary'
                                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                              )}
                            >
                              <StatusIcon status={option} />
                              <span className="flex-1">{STATUS_META[option].label}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>

                  {/* More menu */}
                  <div className="relative ml-auto flex justify-end md:ml-0">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenStatusTaskId(null);
                        setOpenMoreTaskId((prev) => (prev === task.id ? null : task.id));
                      }}
                      aria-expanded={openMoreTaskId === task.id}
                      aria-haspopup="menu"
                      aria-label={`More actions for ${task.title}`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-elevated hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring"
                    >
                      <MoreHorizontal size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>

                    {openMoreTaskId === task.id ? (
                      <div
                        role="menu"
                        aria-label="Task actions"
                        className="absolute top-8 right-0 z-[var(--z-header)] w-44 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMoreTaskId(null);
                            onEditTask(task);
                          }}
                          className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                        >
                          <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                          <span>Edit task</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMoreTaskId(null);
                            onDuplicateTask(task.id);
                          }}
                          className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                        >
                          <Copy size={13} strokeWidth={1.85} aria-hidden="true" />
                          <span>Duplicate task</span>
                        </button>

                        {canReorder ? (
                          <>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={isFirst}
                              onClick={() => {
                                moveByOffset(task.id, -1);
                                setOpenMoreTaskId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40"
                            >
                              <ArrowUp size={13} strokeWidth={1.85} aria-hidden="true" />
                              <span>Move up</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={isLast}
                              onClick={() => {
                                moveByOffset(task.id, 1);
                                setOpenMoreTaskId(null);
                              }}
                              className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary disabled:opacity-40"
                            >
                              <ArrowDown size={13} strokeWidth={1.85} aria-hidden="true" />
                              <span>Move down</span>
                            </button>
                          </>
                        ) : null}

                        <div className="my-1 h-px bg-border-subtle" aria-hidden="true" />

                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setOpenMoreTaskId(null);
                            onRequestDelete(task);
                          }}
                          className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-danger hover:bg-danger-soft"
                        >
                          <Trash2 size={13} strokeWidth={1.85} aria-hidden="true" />
                          <span>Delete task</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Inline Quick Add row */}
      <form onSubmit={handleQuickSubmit} className="flex items-center gap-2.5 px-5 py-3">
        <Plus size={14} strokeWidth={2.1} className="ml-6 shrink-0 text-text-muted" aria-hidden="true" />
        <input
          type="text"
          value={quickTitle}
          onChange={(event) => setQuickTitle(event.target.value)}
          placeholder="Quick add a task…"
          aria-label="Quick add a task"
          className="h-8 min-w-0 flex-1 rounded-sm border-0 bg-transparent text-[13px] text-text-primary placeholder:text-text-muted focus-visible:outline-none"
        />
        {quickTitle.trim().length > 0 ? (
          <Button type="submit" variant="primary" size="sm">
            Add
          </Button>
        ) : null}
      </form>
    </div>
  );
}
