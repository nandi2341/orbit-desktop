import { useState } from 'react';
import {
  AlertCircle,
  Check,
  MousePointer2,
  Orbit,
  RotateCcw,
} from 'lucide-react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import {
  getCursorPackMeta,
  getSingularityPresetMeta,
} from '../../types/desktopCustomization.ts';
import { cn } from '../../utils/cn.ts';
import { CursorStudioSubTab } from './CursorStudioSubTab.tsx';
import { OrbitSingularitySubTab } from './OrbitSingularitySubTab.tsx';

export type DesktopCustomizationSubTab = 'cursor-studio' | 'orbit-singularity';

export function DesktopCustomizationTab() {
  const [subTab, setSubTab] = useState<DesktopCustomizationSubTab>('cursor-studio');

  const appliedCursor = useDesktopCustomizationStore((s) => s.cursor);
  const appliedSingularity = useDesktopCustomizationStore((s) => s.singularity);
  const cursorDirty = useDesktopCustomizationStore((s) => s.cursorDirty);
  const singularityDirty = useDesktopCustomizationStore((s) => s.singularityDirty);
  const saving = useDesktopCustomizationStore((s) => s.saving);
  const error = useDesktopCustomizationStore((s) => s.error);

  const applyCursorDraft = useDesktopCustomizationStore((s) => s.applyCursorDraft);
  const resetCursorDraft = useDesktopCustomizationStore((s) => s.resetCursorDraft);
  const applySingularityDraft = useDesktopCustomizationStore(
    (s) => s.applySingularityDraft,
  );
  const resetSingularityDraft = useDesktopCustomizationStore(
    (s) => s.resetSingularityDraft,
  );

  const isCursorTab = subTab === 'cursor-studio';
  const isDirty = isCursorTab ? cursorDirty : singularityDirty;

  const appliedLabel = isCursorTab
    ? getCursorPackMeta(appliedCursor.pack).label
    : appliedSingularity.preset === 'custom'
      ? 'Custom'
      : getSingularityPresetMeta(appliedSingularity.preset).label;

  function handleReset() {
    if (isCursorTab) {
      resetCursorDraft();
    } else {
      resetSingularityDraft();
    }
  }

  function handleApply() {
    if (isCursorTab) {
      void applyCursorDraft();
    } else {
      void applySingularityDraft();
    }
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      {/* Sub-navigation and action row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Desktop customization sections"
          className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={isCursorTab}
            onClick={() => setSubTab('cursor-studio')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
              isCursorTab
                ? 'border-accent-border bg-accent-soft text-accent'
                : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            <MousePointer2 size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>Cursor Studio</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={!isCursorTab}
            onClick={() => setSubTab('orbit-singularity')}
            className={cn(
              'inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-focus-ring',
              !isCursorTab
                ? 'border-accent-border bg-accent-soft text-accent'
                : 'border-transparent text-text-secondary hover:text-text-primary',
            )}
          >
            <Orbit size={14} strokeWidth={1.85} aria-hidden="true" />
            <span>ORBIT Singularity</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-primary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-45"
          >
            <RotateCcw size={13} strokeWidth={1.9} aria-hidden="true" />
            <span>Reset</span>
          </button>

          <button
            type="button"
            disabled={!isDirty || saving}
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 rounded-md border border-accent bg-accent px-3.5 py-1.5 text-xs font-semibold text-accent-contrast transition-colors duration-[var(--duration-fast)] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-focus-ring disabled:opacity-45"
          >
            <Check size={13} strokeWidth={2.5} aria-hidden="true" />
            <span>{saving ? 'Applying...' : 'Apply changes'}</span>
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-danger"
        >
          <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}

      {/* Active sub-tab panel */}
      <div role="tabpanel" className="w-full min-w-0">
        {isCursorTab ? <CursorStudioSubTab /> : <OrbitSingularitySubTab />}
      </div>

      {/* Footer status bar */}
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-3 text-xs text-text-muted">
        <span>
          Applied: <strong className="font-medium text-text-secondary">{appliedLabel}</strong>
          {isDirty ? ' · Unsaved changes' : ''}
        </span>
        <span>ORBIT preview only · No changes to Windows</span>
      </footer>
    </div>
  );
}
