import { useMemo } from 'react';
import { ArrowRight, Check, Clock, ListTodo, Plus } from 'lucide-react';
import { Badge, Button, Card, type BadgeTone } from '../../../components/ui/index.ts';
import { isSqlitePersistence } from '../../../services/registry.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useTasksStore } from '../../../stores/tasksStore.ts';
import type { TaskPriority } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  filterAndSortTasks,
  formatTaskDueLabel,
  isTaskOverdue,
} from '../../tasks/tasksHelpers.ts';

const PRIORITY_META: Record<TaskPriority, { label: string; tone: BadgeTone }> = {
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'ready' },
};

const MAX_DASHBOARD_TASKS = 5;

export function TodayTasksPanel() {
  const navigate = useAppStore((state) => state.navigate);
  const tasks = useTasksStore((state) => state.tasks);
  const projects = useTasksStore((state) => state.projects);
  const loading = useTasksStore((state) => state.loading);
  const error = useTasksStore((state) => state.error);
  const toggleTaskCompletion = useTasksStore((state) => state.toggleTaskCompletion);

  const todayTasks = useMemo(
    () =>
      filterAndSortTasks(tasks, {
        activeTab: 'today',
        selectedProjectId: null,
        filterPriority: 'all',
        filterStatus: 'all',
        searchQuery: '',
        sortBy: 'manual',
        projects,
      }).slice(0, MAX_DASHBOARD_TASKS),
    [tasks, projects],
  );

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <ListTodo size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">
            Today&apos;s Tasks
          </h3>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('tasks')}
          className="text-accent hover:text-accent-hover"
        >
          <span>View all</span>
          <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
        </Button>
      </div>

      {error ? (
        <p role="alert" className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : loading && tasks.length === 0 ? (
        <p className="m-0 py-6 text-center text-xs text-text-muted">Loading today&apos;s tasks…</p>
      ) : todayTasks.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
          <p className="m-0 text-xs text-text-muted">No tasks due today.</p>
          <Button variant="secondary" size="sm" onClick={() => navigate('tasks')}>
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            <span>Add task</span>
          </Button>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Today's tasks">
          {todayTasks.map((task) => {
            const isChecked = task.status === 'done';
            const priority = PRIORITY_META[task.priority];
            const overdue = isTaskOverdue(task);
            const timeLabel = formatTaskDueLabel(task.dueAt);

            return (
              <li key={task.id}>
                <div className="flex items-center gap-3 rounded-md border border-transparent px-2 py-2 transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover">
                  <button
                    type="button"
                    role="checkbox"
                    onClick={() => void toggleTaskCompletion(task.id)}
                    aria-checked={isChecked}
                    aria-label={`Mark "${task.title}" as ${isChecked ? 'not completed' : 'completed'}`}
                    className={cn(
                      'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isChecked
                        ? 'border-accent bg-accent text-text-on-accent'
                        : 'border-border-strong bg-transparent hover:border-accent',
                    )}
                  >
                    {isChecked ? <Check size={11} strokeWidth={2.7} aria-hidden="true" /> : null}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('tasks')}
                    className={cn(
                      'min-w-0 flex-1 truncate text-left text-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isChecked
                        ? 'text-text-muted line-through'
                        : 'text-text-primary hover:text-accent',
                    )}
                  >
                    {task.title}
                  </button>

                  <Badge tone={priority.tone} className="shrink-0 px-2 py-0.5 text-[11px]">
                    {priority.label}
                  </Badge>

                  <span
                    className={cn(
                      'flex shrink-0 items-center gap-1 text-xs tabular-nums',
                      overdue ? 'font-medium text-danger' : 'text-text-muted',
                    )}
                  >
                    <Clock size={12} strokeWidth={1.8} aria-hidden="true" />
                    <span>{timeLabel}</span>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border-subtle pt-2.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('tasks')}
          className="text-accent hover:text-accent-hover"
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          <span>Add task</span>
        </Button>
        <span className="text-[11px] text-text-muted">
          {isSqlitePersistence() ? 'Saved locally · SQLite' : 'Synced in-memory · SQLite on desktop'}
        </span>
      </div>
    </Card>
  );
}
