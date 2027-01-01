import { useEffect, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { useFocusStore } from '../../../stores/focusStore.ts';
import { formatSessionDateTime } from '../focusHelpers.ts';

const HISTORY_PAGE_SIZE = 20;

export interface FocusHistoryModalProps {
  open: boolean;
  onClose: () => void;
}

export function FocusHistoryModal({ open, onClose }: FocusHistoryModalProps) {
  const historyPage = useFocusStore((s) => s.historyPage);
  const historyLoading = useFocusStore((s) => s.historyLoading);
  const historyError = useFocusStore((s) => s.historyError);
  const loadHistory = useFocusStore((s) => s.loadHistory);
  const deleteSession = useFocusStore((s) => s.deleteSession);

  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    void loadHistory(HISTORY_PAGE_SIZE, 0);
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, loadHistory, onClose]);

  if (!open) return null;

  const items = historyPage?.items ?? [];
  const total = historyPage?.total ?? 0;
  const hasMore = items.length < total;

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/85 p-4"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Focus session history"
        className="flex max-h-[82vh] w-full max-w-[600px] flex-col rounded-xl border border-border-strong bg-surface shadow-elevated"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div className="flex min-w-0 items-center gap-2">
            <History
              size={16}
              strokeWidth={1.85}
              className="shrink-0 text-accent"
              aria-hidden="true"
            />
            <h2 className="truncate text-base font-semibold text-text-primary">
              Focus History
            </h2>
            <span className="text-xs text-text-muted tabular-nums">({total})</span>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close focus history"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-transparent text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {historyError ? (
            <div
              role="alert"
              className="mb-3 flex items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger"
            >
              <span className="flex min-w-0 items-center gap-2">
                <AlertCircle size={14} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{historyError}</span>
              </span>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  void loadHistory(HISTORY_PAGE_SIZE, 0);
                }}
                className="h-7 px-2 text-xs"
              >
                Retry
              </Button>
            </div>
          ) : null}

          {historyLoading && items.length === 0 ? (
            <p className="py-10 text-center text-xs text-text-muted">
              Loading session history...
            </p>
          ) : items.length === 0 ? (
            <div className="py-10 text-center">
              <p className="text-sm font-medium text-text-secondary">
                No recorded focus sessions yet.
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Start a focus timer session and let it finish to record your progress.
              </p>
            </div>
          ) : (
            <ul className="m-0 flex list-none flex-col divide-y divide-border-subtle p-0">
              {items.map((session) => {
                const isCompleted = session.status === 'completed';
                return (
                  <li
                    key={session.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      {isCompleted ? (
                        <CheckCircle2
                          size={16}
                          strokeWidth={1.9}
                          className="mt-0.5 shrink-0 text-ready"
                          aria-label="Completed"
                        />
                      ) : (
                        <XCircle
                          size={16}
                          strokeWidth={1.9}
                          className="mt-0.5 shrink-0 text-text-muted"
                          aria-label="Cancelled"
                        />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium text-text-primary">
                          {session.title}
                        </div>
                        <div className="truncate text-xs text-text-muted">
                          {formatSessionDateTime(session.endedAt)}
                          {session.linkedTaskTitle
                            ? ` / Task: ${session.linkedTaskTitle}`
                            : ''}
                          {!isCompleted ? ' / Cancelled' : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="text-xs font-semibold text-text-secondary tabular-nums">
                        {Math.max(1, Math.round(session.elapsedSecs / 60))} min
                      </span>

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => {
                          void deleteSession(session.id);
                        }}
                        aria-label={`Delete session ${session.title}`}
                        title="Delete session"
                        className="h-8 w-8 text-text-muted hover:text-danger"
                      >
                        <Trash2 size={14} strokeWidth={1.85} aria-hidden="true" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {hasMore ? (
            <div className="flex justify-center pt-3 pb-1">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={historyLoading}
                onClick={() => {
                  void loadHistory(HISTORY_PAGE_SIZE, items.length);
                }}
              >
                {historyLoading ? 'Loading...' : 'Load more'}
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
