import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  CheckSquare,
  Clock,
  Layers,
  Music,
  Timer,
} from 'lucide-react';
import { OrbitLogoMark } from '../../../components/ui/OrbitLogoMark.tsx';
import type {
  OrbitBarModuleEntry,
  OrbitBarModuleId,
  OrbitBarModuleMode,
} from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';
import { OrbitBarCardHeader, OrbitBarSelect } from './OrbitBarControls.tsx';

export interface ContentModulesSubTabProps {
  modules: readonly OrbitBarModuleEntry[];
  onToggleModule: (id: OrbitBarModuleId, enabled: boolean) => void;
  onChangeMode: (id: OrbitBarModuleId, mode: OrbitBarModuleMode) => void;
  onMoveModule: (id: OrbitBarModuleId, direction: 'up' | 'down') => void;
}

const MODULE_META: Record<
  OrbitBarModuleId,
  { label: string; icon: typeof Timer | 'logo' }
> = {
  logo: { label: 'ORBIT Logo', icon: 'logo' },
  focus: { label: 'Focus Timer', icon: Timer },
  music: { label: 'Music Indicator', icon: Music },
  datetime: { label: 'Date and Time', icon: Clock },
  tasks: { label: 'Task Summary', icon: CheckSquare },
  calendar: { label: 'Calendar Information', icon: Calendar },
  notifications: { label: 'Notification Indicator', icon: Bell },
  system: { label: 'System Status', icon: Activity },
};

const MODE_OPTIONS: readonly { value: OrbitBarModuleMode; label: string }[] = [
  { value: 'detailed', label: 'Detailed' },
  { value: 'compact', label: 'Compact' },
  { value: 'expanded-only', label: 'Expanded only' },
];

export function ContentModulesSubTab({
  modules,
  onToggleModule,
  onChangeMode,
  onMoveModule,
}: ContentModulesSubTabProps) {
  const reorderableIndices = modules
    .map((m, idx) => (m.id === 'logo' ? -1 : idx))
    .filter((idx) => idx >= 0);
  const firstReorderableIdx = reorderableIndices[0] ?? 1;
  const lastReorderableIdx =
    reorderableIndices[reorderableIndices.length - 1] ?? modules.length - 1;

  return (
    <section className="rounded-xl border border-border-subtle bg-surface p-5">
      <OrbitBarCardHeader
        icon={<Layers size={16} strokeWidth={1.85} />}
        title="Content & priority"
      />

      <p className="mb-4 text-xs leading-relaxed text-text-secondary">
        The compact bar shows up to two items beside the logo, in priority order. Music takes the place of an idle timer during playback.
      </p>

      <div className="divide-y divide-border-subtle border-t border-b border-border-subtle">
        {modules.map((entry, idx) => {
          const meta = MODULE_META[entry.id];
          const isLogo = entry.id === 'logo';
          const canMoveUp = !isLogo && idx > firstReorderableIdx;
          const canMoveDown = !isLogo && idx < lastReorderableIdx;

          return (
            <div
              key={entry.id}
              className="flex flex-wrap items-center justify-between gap-3 py-3"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {meta.icon === 'logo' ? (
                  <OrbitLogoMark size={16} className="shrink-0 text-text-primary" />
                ) : (
                  <meta.icon
                    size={15}
                    strokeWidth={1.85}
                    className={cn(
                      'shrink-0',
                      entry.enabled ? 'text-accent' : 'text-text-muted',
                    )}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={cn(
                    'truncate text-sm font-medium',
                    entry.enabled ? 'text-text-primary' : 'text-text-secondary',
                  )}
                >
                  {meta.label}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {!isLogo ? (
                  <>
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={!canMoveUp}
                        onClick={() => onMoveModule(entry.id, 'up')}
                        aria-label={`Move ${meta.label} up`}
                        title="Move up"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-bg text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-35"
                      >
                        <ArrowUp size={13} strokeWidth={2} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={!canMoveDown}
                        onClick={() => onMoveModule(entry.id, 'down')}
                        aria-label={`Move ${meta.label} down`}
                        title="Move down"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-bg text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-35"
                      >
                        <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>

                    <OrbitBarSelect
                      id={`orbit-bar-module-mode-${entry.id}`}
                      label={`${meta.label} display mode`}
                      value={entry.mode}
                      options={MODE_OPTIONS}
                      compact
                      onChange={(mode) => onChangeMode(entry.id, mode)}
                    />
                  </>
                ) : null}

                <button
                  type="button"
                  role="switch"
                  aria-checked={entry.enabled}
                  aria-label={`Toggle ${meta.label}`}
                  onClick={() => onToggleModule(entry.id, !entry.enabled)}
                  className={cn(
                    'relative inline-flex h-[22px] w-10 shrink-0 items-center rounded-pill border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    entry.enabled
                      ? 'border-accent-border bg-accent'
                      : 'border-border-strong bg-surface-elevated',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none inline-block h-4 w-4 rounded-pill transition-transform duration-[var(--duration-fast)]',
                      entry.enabled
                        ? 'translate-x-[20px] bg-text-on-accent'
                        : 'translate-x-[2px] bg-text-primary',
                    )}
                  />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-3 text-[11px] leading-relaxed text-text-muted">
        Compact simplifies the item in both states. Expanded only keeps it out of the pill. System status uses sample readings.
      </p>
    </section>
  );
}
