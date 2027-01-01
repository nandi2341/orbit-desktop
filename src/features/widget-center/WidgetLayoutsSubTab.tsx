import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Monitor,
  Pencil,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import type { WidgetLayoutProfile } from '../../types/widgetCenter.ts';
import { cn } from '../../utils/cn.ts';
import {
  getLayoutSlotCounts,
  getWidgetCatalogItem,
  isCurrentLayoutSynced,
  WIDGET_CENTER_LIMITS,
} from './widgetCenterConfig.ts';
import { getWidgetIcon, getWidgetToneTextClass } from './WidgetIcons.tsx';

function LayoutWireframePreview({ layout }: { layout: WidgetLayoutProfile }) {
  const visibleSlots = layout.slots.filter((s) => s.visible);

  return (
    <div className="relative h-32 w-full overflow-hidden rounded-t-xl border-b border-border-subtle bg-gradient-to-br from-surface-elevated via-bg to-bg">
      {visibleSlots.length === 0 ? (
        <div className="flex h-full items-center justify-center text-[11px] text-text-muted">
          No visible slots
        </div>
      ) : (
        visibleSlots.map((slot) => {
          const meta = getWidgetCatalogItem(slot.id);
          const Icon = getWidgetIcon(slot.id);
          const left = Math.max(4, Math.min(72, slot.x));
          const top = Math.max(8, Math.min(68, slot.y));
          return (
            <div
              key={slot.id}
              title={meta.title}
              style={{ left: `${left}%`, top: `${top}%` }}
              className="absolute flex h-10 w-[26%] items-center justify-center rounded-md border border-border-strong bg-surface/85"
            >
              <Icon
                size={15}
                strokeWidth={1.9}
                className={getWidgetToneTextClass(meta.toneToken)}
                aria-hidden="true"
              />
            </div>
          );
        })
      )}
    </div>
  );
}

export function WidgetLayoutsSubTab() {
  const config = useWidgetCenterStore((s) => s.config);
  const applyLayout = useWidgetCenterStore((s) => s.applyLayout);
  const saveCurrentLayout = useWidgetCenterStore((s) => s.saveCurrentLayout);
  const saveLayoutAsNew = useWidgetCenterStore((s) => s.saveLayoutAsNew);
  const renameLayout = useWidgetCenterStore((s) => s.renameLayout);
  const duplicateLayout = useWidgetCenterStore((s) => s.duplicateLayout);
  const deleteLayout = useWidgetCenterStore((s) => s.deleteLayout);
  const openArrangeOverlay = useWidgetCenterStore((s) => s.openArrangeOverlay);

  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const activeLayout =
    config.layouts.find((l) => l.id === config.activeLayoutId) ?? config.layouts[0];
  const synced = isCurrentLayoutSynced(config);

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault();
    const created = await saveLayoutAsNew(newName);
    if (created) {
      setNewName('');
      setCreating(false);
    }
  }

  async function handleRenameSubmit(event: FormEvent, layoutId: string) {
    event.preventDefault();
    const ok = await renameLayout(layoutId, renameDraft);
    if (ok) {
      setRenamingId(null);
      setRenameDraft('');
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-text-primary">Layout profiles</h3>
          <p className="mt-0.5 text-xs text-text-muted">
            {activeLayout ? `${activeLayout.name} · Current layout` : 'No active layout'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCreating((prev) => !prev);
              setNewName('');
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface px-3 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
          >
            <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
            <span>Save as new</span>
          </button>

          <button
            type="button"
            disabled={synced && Boolean(activeLayout?.builtIn)}
            onClick={() => void saveCurrentLayout()}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-focus-ring disabled:cursor-not-allowed disabled:opacity-55',
              synced
                ? 'border-border bg-surface-elevated text-text-secondary'
                : 'border-accent bg-accent text-text-on-accent hover:bg-accent-hover',
            )}
          >
            <Save size={13} strokeWidth={2} aria-hidden="true" />
            <span>Save layout</span>
          </button>
        </div>
      </div>

      {/* Inline Save as new form */}
      {creating ? (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="flex flex-wrap items-center gap-2 rounded-xl border border-accent-border bg-surface p-3.5"
        >
          <label htmlFor="new-layout-name" className="sr-only">
            New layout profile name
          </label>
          <input
            id="new-layout-name"
            type="text"
            autoFocus
            maxLength={WIDGET_CENTER_LIMITS.maxLayoutNameLength}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Custom layout name..."
            className="h-8 min-w-[200px] flex-1 rounded-md border border-border bg-bg px-3 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-focus-ring"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex h-8 items-center rounded-md bg-accent px-3 text-xs font-medium text-text-on-accent hover:bg-accent-hover disabled:opacity-50"
          >
            Save profile
          </button>
          <button
            type="button"
            onClick={() => setCreating(false)}
            className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-text-secondary hover:text-text-primary"
          >
            Cancel
          </button>
        </form>
      ) : null}

      {/* Layout cards grid */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {config.layouts.map((layout) => {
          const isCurrent = layout.id === config.activeLayoutId;
          const counts = getLayoutSlotCounts(layout);
          const isRenaming = renamingId === layout.id;
          const isConfirmingDelete = confirmDeleteId === layout.id;

          return (
            <article
              key={layout.id}
              className={cn(
                'flex flex-col overflow-hidden rounded-xl border bg-surface transition-colors',
                isCurrent ? 'border-accent-border' : 'border-border-subtle hover:border-border-strong',
              )}
            >
              <LayoutWireframePreview layout={layout} />

              <div className="flex flex-1 flex-col gap-3 p-4">
                {isRenaming ? (
                  <form
                    onSubmit={(e) => void handleRenameSubmit(e, layout.id)}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      type="text"
                      autoFocus
                      maxLength={WIDGET_CENTER_LIMITS.maxLayoutNameLength}
                      aria-label="Rename layout profile"
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className="h-7 min-w-0 flex-1 rounded-sm border border-border bg-bg px-2 text-xs text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                    />
                    <button
                      type="submit"
                      className="inline-flex h-7 items-center rounded-sm bg-accent px-2 text-[11px] font-medium text-text-on-accent"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenamingId(null)}
                      className="inline-flex h-7 items-center rounded-sm border border-border px-2 text-[11px] text-text-secondary"
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-col gap-0.5">
                    <div className="flex items-center gap-1.5">
                      <h4 className="truncate text-sm font-semibold text-text-primary">
                        {layout.name}
                      </h4>
                      {isCurrent ? (
                        <Check
                          size={14}
                          strokeWidth={2.4}
                          className="shrink-0 text-accent"
                          aria-label="Active layout"
                        />
                      ) : null}
                    </div>
                    <p className="text-xs text-text-muted tabular-nums">
                      {counts.total} {counts.total === 1 ? 'widget' : 'widgets'} · {counts.hidden}{' '}
                      hidden
                    </p>
                  </div>
                )}

                {isConfirmingDelete ? (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-2.5 py-2 text-[11px] text-danger">
                    <span>Delete this layout?</span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          void deleteLayout(layout.id);
                          setConfirmDeleteId(null);
                        }}
                        className="rounded-sm bg-danger px-2 py-0.5 font-semibold text-text-on-accent"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-sm border border-border bg-surface px-2 py-0.5 text-text-primary"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-auto flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={layout.builtIn}
                        aria-label={`Rename ${layout.name}`}
                        title={
                          layout.builtIn ? 'Built-in layouts cannot be renamed' : `Rename ${layout.name}`
                        }
                        onClick={() => {
                          setRenamingId(layout.id);
                          setRenameDraft(layout.name);
                        }}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Pencil size={13} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Duplicate ${layout.name}`}
                        title={`Duplicate ${layout.name}`}
                        onClick={() => void duplicateLayout(layout.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Copy size={13} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={layout.builtIn}
                        aria-label={`Delete ${layout.name}`}
                        title={
                          layout.builtIn ? 'Built-in layouts cannot be deleted' : `Delete ${layout.name}`
                        }
                        onClick={() => setConfirmDeleteId(layout.id)}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted hover:bg-danger-soft hover:text-danger disabled:cursor-not-allowed disabled:opacity-35 focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Trash2 size={13} strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    </div>

                    {isCurrent ? (
                      <button
                        type="button"
                        onClick={openArrangeOverlay}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-surface-elevated px-3 text-xs font-medium text-text-primary hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Monitor size={13} strokeWidth={1.9} aria-hidden="true" />
                        <span>Arrange</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void applyLayout(layout.id)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-bg px-3 text-xs font-medium text-text-primary hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                      >
                        <Monitor size={13} strokeWidth={1.9} aria-hidden="true" />
                        <span>Apply</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
