import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';

export interface SaveCustomThemeModalProps {
  open: boolean;
  defaultName: string;
  saving: boolean;
  onClose: () => void;
  onSave: (name: string) => Promise<void>;
}

/**
 * Accessible modal for saving the current Theme Studio draft as a named custom theme.
 */
export function SaveCustomThemeModal({
  open,
  defaultName,
  saving,
  onClose,
  onSave,
}: SaveCustomThemeModalProps) {
  const [name, setName] = useState(defaultName);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      setName(defaultName);
      setError(null);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (previousFocusRef.current) {
      previousFocusRef.current.focus();
      previousFocusRef.current = null;
    }
  }, [open, defaultName]);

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

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a name for your custom theme.');
      return;
    }
    if (trimmed.length > 64) {
      setError('Theme name must be 64 characters or fewer.');
      return;
    }
    setError(null);
    try {
      await onSave(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save theme.');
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
        aria-labelledby="save-custom-theme-title"
        className="w-full max-w-md rounded-xl border border-border-strong bg-surface p-5 shadow-[var(--shadow-elevated)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h3 id="save-custom-theme-title" className="text-base font-semibold text-text-primary">
            Save custom theme
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconOnly
            onClick={onClose}
            aria-label="Close save theme dialog"
          >
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </Button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="custom-theme-name-input" className="text-xs font-medium text-text-secondary">
              Theme name
            </label>
            <input
              ref={inputRef}
              id="custom-theme-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Nordic Dusk"
              maxLength={64}
              className="h-9 rounded-md border border-border bg-bg px-3 text-sm text-text-primary placeholder:text-text-muted focus:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            />
            {error ? (
              <p role="alert" className="text-xs text-danger">
                {error}
              </p>
            ) : (
              <p className="text-xs text-text-muted">
                Stores your base preset, accent color, and any advanced color overrides locally.
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save theme'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
