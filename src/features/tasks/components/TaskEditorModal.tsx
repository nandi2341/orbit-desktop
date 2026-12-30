import { useEffect, useState, type FormEvent } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type {
  CreateTaskInput,
  EntityId,
  Task,
  TaskPriority,
  TaskProject,
  TaskStatus,
  UpdateTaskInput,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  fromLocalDateTimeParts,
  runTaskEditorSave,
  toLocalDateTimeParts,
} from '../tasksHelpers.ts';

interface TaskEditorModalProps {
  open: boolean;
  editingTask: Task | null;
  projects: readonly TaskProject[];
  defaultStatus?: TaskStatus;
  defaultProjectId?: EntityId | null;
  defaultDueIso?: string | null;
  onClose: () => void;
  onCreate: (input: CreateTaskInput) => Promise<boolean>;
  onUpdate: (id: EntityId, input: UpdateTaskInput) => Promise<boolean>;
  getLatestError?: () => string | null;
  onAddSubtask: (taskId: EntityId, title: string) => Promise<void>;
  onToggleSubtask: (taskId: EntityId, subtaskId: EntityId) => Promise<void>;
  onDeleteSubtask: (taskId: EntityId, subtaskId: EntityId) => Promise<void>;
  onRequestDelete: (task: Task) => void;
}

export function TaskEditorModal({
  open,
  editingTask,
  projects,
  defaultStatus = 'todo',
  defaultProjectId = null,
  defaultDueIso = null,
  onClose,
  onCreate,
  onUpdate,
  getLatestError,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onRequestDelete,
}: TaskEditorModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [projectId, setProjectId] = useState<string>('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [titleError, setTitleError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [subtaskDraft, setSubtaskDraft] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitleError(null);
    setSubmitError(null);
    setSubmitting(false);
    setSubtaskDraft('');

    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description);
      setStatus(editingTask.status);
      setPriority(editingTask.priority);
      setProjectId(editingTask.projectId ?? '');
      const parts = toLocalDateTimeParts(editingTask.dueAt);
      setDueDate(parts.date);
      setDueTime(parts.time);
    } else {
      setTitle('');
      setDescription('');
      setStatus(defaultStatus);
      setPriority('medium');
      setProjectId(defaultProjectId ?? '');
      const parts = toLocalDateTimeParts(defaultDueIso);
      setDueDate(parts.date);
      setDueTime(parts.time);
    }
  }, [open, editingTask, defaultStatus, defaultProjectId, defaultDueIso]);

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setTitleError('Task title is required.');
      return;
    }

    const dueAt = fromLocalDateTimeParts(dueDate, dueTime);
    const payload = {
      title: cleanTitle,
      description: description.trim(),
      status,
      priority,
      projectId: projectId ? projectId : null,
      dueAt,
    };

    setSubmitError(null);
    setSubmitting(true);
    try {
      const outcome = await runTaskEditorSave(
        () => (editingTask ? onUpdate(editingTask.id, payload) : onCreate(payload)),
        getLatestError,
      );
      if (outcome.shouldClose) {
        onClose();
      } else {
        setSubmitError(outcome.errorMessage);
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddSubtask(event: FormEvent) {
    event.preventDefault();
    if (!editingTask) return;
    const clean = subtaskDraft.trim();
    if (!clean) return;
    await onAddSubtask(editingTask.id, clean);
    setSubtaskDraft('');
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-editor-title"
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/75 p-4"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-xl border border-border-strong bg-surface-elevated shadow-elevated">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <h3 id="task-editor-title" className="text-sm font-semibold text-text-primary">
            {editingTask ? 'Edit task' : 'Create new task'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close task dialog"
            className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
          >
            <X size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {submitError ? (
            <p
              role="alert"
              className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              {submitError}
            </p>
          ) : null}

          {/* Title */}
          <div className="space-y-1.5">
            <label htmlFor="task-title-input" className="text-xs font-medium text-text-secondary">
              Title <span className="text-danger">*</span>
            </label>
            <input
              id="task-title-input"
              type="text"
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                if (titleError) setTitleError(null);
              }}
              placeholder="e.g. Finalize sprint checklist"
              autoFocus
              className="h-9 w-full rounded-md border border-border-subtle bg-bg px-3 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
            {titleError ? (
              <p role="alert" className="text-xs text-danger">
                {titleError}
              </p>
            ) : null}
          </div>

          {/* Description */}
          <div className="space-y-1.5">
            <label htmlFor="task-desc-input" className="text-xs font-medium text-text-secondary">
              Description
            </label>
            <textarea
              id="task-desc-input"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
              placeholder="Optional notes or details…"
              className="w-full resize-y rounded-md border border-border-subtle bg-bg px-3 py-2 text-xs leading-relaxed text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
            />
          </div>

          {/* Status / Priority / Project */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <label htmlFor="task-status-select" className="text-xs font-medium text-text-secondary">
                Status
              </label>
              <select
                id="task-status-select"
                value={status}
                onChange={(event) => setStatus(event.target.value as TaskStatus)}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="done">Completed</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="task-priority-select"
                className="text-xs font-medium text-text-secondary"
              >
                Priority
              </label>
              <select
                id="task-priority-select"
                value={priority}
                onChange={(event) => setPriority(event.target.value as TaskPriority)}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="task-project-select"
                className="text-xs font-medium text-text-secondary"
              >
                Project
              </label>
              <select
                id="task-project-select"
                value={projectId}
                onChange={(event) => setProjectId(event.target.value)}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              >
                <option value="">No project</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Due date & time */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="task-date-input" className="text-xs font-medium text-text-secondary">
                Due date
              </label>
              <input
                id="task-date-input"
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="task-time-input" className="text-xs font-medium text-text-secondary">
                Due time
              </label>
              <input
                id="task-time-input"
                type="time"
                value={dueTime}
                disabled={!dueDate}
                onChange={(event) => setDueTime(event.target.value)}
                className="h-9 w-full rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary focus-visible:border-accent-border focus-visible:outline-none disabled:opacity-45"
              />
            </div>
          </div>

          {/* Subtasks (when editing existing task) */}
          {editingTask ? (
            <div className="space-y-2 border-t border-border-subtle pt-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-secondary">Subtasks</span>
                <span className="text-[11px] text-text-muted tabular-nums">
                  {editingTask.subtasks.filter((s) => s.completed).length}/
                  {editingTask.subtasks.length}
                </span>
              </div>

              {editingTask.subtasks.length > 0 ? (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {editingTask.subtasks.map((sub) => (
                    <li
                      key={sub.id}
                      className="flex items-center gap-2 rounded-md border border-border-subtle bg-bg/50 px-2.5 py-1.5"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={sub.completed}
                        aria-label={`Toggle subtask "${sub.title}"`}
                        onClick={() => void onToggleSubtask(editingTask.id, sub.id)}
                        className={cn(
                          'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border',
                          sub.completed
                            ? 'border-accent bg-accent text-text-on-accent'
                            : 'border-border-strong bg-surface',
                        )}
                      >
                        {sub.completed ? <Check size={10} strokeWidth={2.8} aria-hidden="true" /> : null}
                      </button>
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-xs',
                          sub.completed ? 'text-text-muted line-through' : 'text-text-primary',
                        )}
                      >
                        {sub.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => void onDeleteSubtask(editingTask.id, sub.id)}
                        aria-label={`Delete subtask "${sub.title}"`}
                        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-danger-soft hover:text-danger"
                      >
                        <X size={12} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={subtaskDraft}
                  onChange={(event) => setSubtaskDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      void handleAddSubtask(event);
                    }
                  }}
                  placeholder="Add subtask…"
                  aria-label="New subtask title"
                  className="h-8 min-w-0 flex-1 rounded-md border border-border-subtle bg-bg px-2.5 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-none"
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={!subtaskDraft.trim()}
                  onClick={(event) => void handleAddSubtask(event)}
                >
                  <Plus size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Add</span>
                </Button>
              </div>
            </div>
          ) : null}

          {/* Footer buttons */}
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-border-subtle pt-3.5">
            {editingTask ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                onClick={() => onRequestDelete(editingTask)}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Delete</span>
              </Button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={submitting}>
                {editingTask ? 'Save changes' : 'Create task'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
