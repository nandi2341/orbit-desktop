import { useState } from 'react';
import { ArrowRight, Check, Clock, ListTodo, Plus } from 'lucide-react';
import { Badge, Button, Card, type BadgeTone } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { cn } from '../../../utils/cn.ts';
import {
  DASHBOARD_PREVIEW_TASKS,
  type PreviewTaskPriority,
} from '../dashboardPreviewData.ts';

const PRIORITY_META: Record<PreviewTaskPriority, { label: string; tone: BadgeTone }> = {
  high: { label: 'High', tone: 'danger' },
  medium: { label: 'Medium', tone: 'warning' },
  low: { label: 'Low', tone: 'ready' },
};

export function TodayTasksPanel() {
  const navigate = useAppStore((state) => state.navigate);
  const [checkedIds, setCheckedIds] = useState<ReadonlySet<string>>(
    () => new Set(DASHBOARD_PREVIEW_TASKS.filter((task) => task.defaultCompleted).map((task) => task.id)),
  );

  function togglePreviewTask(id: string) {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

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

      <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Today's preview tasks">
        {DASHBOARD_PREVIEW_TASKS.map((task) => {
          const isChecked = checkedIds.has(task.id);
          const priority = PRIORITY_META[task.priority];

          return (
            <li key={task.id}>
              <div className="flex items-center gap-3 rounded-md border border-transparent px-2 py-2 transition-colors duration-[var(--duration-fast)] hover:border-border-subtle hover:bg-surface-hover">
                <button
                  type="button"
                  onClick={() => togglePreviewTask(task.id)}
                  aria-pressed={isChecked}
                  aria-label={`Toggle preview completion for ${task.title}`}
                  className={cn(
                    'flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    isChecked
                      ? 'border-accent bg-accent text-text-on-accent'
                      : 'border-border-strong bg-transparent hover:border-accent',
                  )}
                >
                  {isChecked ? <Check size={11} strokeWidth={2.7} aria-hidden="true" /> : null}
                </button>

                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm transition-colors duration-[var(--duration-fast)]',
                    isChecked ? 'text-text-muted line-through' : 'text-text-primary',
                  )}
                >
                  {task.title}
                </span>

                <Badge tone={priority.tone} className="shrink-0 px-2 py-0.5 text-[11px]">
                  {priority.label}
                </Badge>

                <span className="flex shrink-0 items-center gap-1 text-xs text-text-muted tabular-nums">
                  <Clock size={12} strokeWidth={1.8} aria-hidden="true" />
                  <span>{task.time}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>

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
        <span className="text-[11px] text-text-muted">Preview checkboxes · local UI only</span>
      </div>
    </Card>
  );
}
