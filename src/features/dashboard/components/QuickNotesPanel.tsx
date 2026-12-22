import { FileText, Plus } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { DASHBOARD_PREVIEW_NOTES } from '../dashboardPreviewData.ts';

export function QuickNotesPanel() {
  const navigate = useAppStore((state) => state.navigate);

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <FileText size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Quick Notes</h3>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => navigate('notes')}
          aria-label="Open Notes workspace"
          title="Open Notes (Phase 3)"
          className="h-7 w-7"
        >
          <Plus size={16} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Quick notes preview">
        {DASHBOARD_PREVIEW_NOTES.map((note) => (
          <li key={note.id}>
            <button
              type="button"
              onClick={() => navigate('notes')}
              className="flex w-full flex-col gap-1 rounded-md border border-border-subtle bg-bg/50 px-3 py-2.5 text-left transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <FileText
                    size={13}
                    strokeWidth={1.8}
                    className="shrink-0 text-accent-secondary"
                    aria-hidden="true"
                  />
                  <span className="truncate text-xs font-semibold text-text-primary">
                    {note.title}
                  </span>
                </div>
                <span className="shrink-0 text-[10px] text-text-muted whitespace-nowrap">
                  {note.updatedLabel}
                </span>
              </div>
              <p className="m-0 line-clamp-1 text-xs text-text-secondary">{note.excerpt}</p>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
