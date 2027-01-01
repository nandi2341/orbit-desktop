import { useEffect, useRef, useState } from 'react';
import { Check, Trash2, X } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import type { CustomThemeRecord } from '../../../types/theme.ts';
import { getPresetById } from '../themePresets.ts';

export interface MyThemesModalProps {
  open: boolean;
  themes: readonly CustomThemeRecord[];
  activeDraftId: string;
  onClose: () => void;
  onSelect: (theme: CustomThemeRecord) => void;
  onDelete: (id: string) => Promise<void>;
}

/**
 * Modal for browsing, selecting, and deleting saved custom themes.
 */
export function MyThemesModal({
  open,
  themes,
  activeDraftId,
  onClose,
  onSelect,
  onDelete,
}: MyThemesModalProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setConfirmDeleteId(null);
      window.setTimeout(() => closeBtnRef.current?.focus(), 0);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  async function handleConfirmDelete(id: string) {
    setDeletingId(id);
    try {
      await onDelete(id);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/80 p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="my-themes-title"
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-border-strong bg-surface p-5 shadow-[var(--shadow-elevated)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h3 id="my-themes-title" className="text-base font-semibold text-text-primary">
              My themes
            </h3>
            <p className="text-xs text-text-muted">
              Select a saved theme to load it into Live preview.
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close my themes dialog"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-transparent text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1">
          {themes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border-strong bg-bg/50 px-4 py-8 text-center">
              <p className="text-sm font-medium text-text-primary">No saved themes yet</p>
              <p className="mt-1 text-xs text-text-muted">
                Adjust a preset or accent color, then use Save as... to keep it here.
              </p>
            </div>
          ) : (
            themes.map((theme) => {
              const preset = getPresetById(theme.basePresetId);
              const isSelected = theme.id === activeDraftId;
              const isConfirming = confirmDeleteId === theme.id;
              return (
                <div
                  key={theme.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-bg/60 p-3"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(theme);
                      onClose();
                    }}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
                  >
                    <span
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border-strong"
                      style={{ backgroundColor: theme.accentColor }}
                      aria-hidden="true"
                    >
                      {isSelected ? (
                        <Check size={14} strokeWidth={2.5} className="text-bg" />
                      ) : null}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-text-primary">
                          {theme.name}
                        </span>
                        {isSelected ? <Badge tone="accent">Selected</Badge> : null}
                      </span>
                      <span className="truncate text-xs text-text-muted">
                        Based on {preset.name} ({theme.baseMode}) · {theme.accentColor}
                      </span>
                    </span>
                  </button>

                  {isConfirming ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setConfirmDeleteId(null)}
                        disabled={deletingId === theme.id}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={deletingId === theme.id}
                        onClick={() => void handleConfirmDelete(theme.id)}
                        className="border-danger-border bg-danger-soft text-danger"
                      >
                        {deletingId === theme.id ? 'Deleting...' : 'Delete'}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      iconOnly
                      aria-label={`Delete ${theme.name}`}
                      onClick={() => setConfirmDeleteId(theme.id)}
                      className="text-text-muted hover:text-danger"
                    >
                      <Trash2 size={14} strokeWidth={1.8} aria-hidden="true" />
                    </Button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
