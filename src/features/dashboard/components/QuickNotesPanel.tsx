import { useMemo } from 'react';
import { FileText, Plus } from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { useNotesStore } from '../../../stores/notesStore.ts';
import { extractNoteExcerpt, formatRelativeNoteTime } from '../../notes/notesHelpers.ts';

const MAX_QUICK_NOTES = 2;

export function QuickNotesPanel() {
  const navigate = useAppStore((state) => state.navigate);
  const notes = useNotesStore((state) => state.notes);
  const loading = useNotesStore((state) => state.loading);
  const error = useNotesStore((state) => state.error);
  const setSelectedNoteId = useNotesStore((state) => state.setSelectedNoteId);
  const setLibraryView = useNotesStore((state) => state.setLibraryView);
  const createNote = useNotesStore((state) => state.createNote);

  const recentNotes = useMemo(() => {
    return notes
      .filter((note) => note.trashedAt === null && !note.archived)
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      })
      .slice(0, MAX_QUICK_NOTES);
  }, [notes]);

  async function handleCreateQuickNote() {
    const created = await createNote({ title: 'Untitled note' });
    if (created) {
      navigate('notes');
    }
  }

  function handleOpenNote(id: string) {
    setLibraryView('all');
    setSelectedNoteId(id);
    navigate('notes');
  }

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
          onClick={() => void handleCreateQuickNote()}
          aria-label="Create new note"
          title="Create new note in Notes workspace"
          className="h-7 w-7"
        >
          <Plus size={16} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      {error ? (
        <p role="alert" className="m-0 rounded-md border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
          {error}
        </p>
      ) : loading && notes.length === 0 ? (
        <p className="m-0 py-4 text-center text-xs text-text-muted">Loading notes…</p>
      ) : recentNotes.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-4 text-center">
          <p className="m-0 text-xs text-text-muted">No notes yet.</p>
          <Button variant="secondary" size="sm" onClick={() => void handleCreateQuickNote()}>
            <Plus size={13} strokeWidth={2} aria-hidden="true" />
            <span>Create note</span>
          </Button>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-label="Recent notes">
          {recentNotes.map((note) => (
            <li key={note.id}>
              <button
                type="button"
                onClick={() => handleOpenNote(note.id)}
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
                    {formatRelativeNoteTime(note.updatedAt)}
                  </span>
                </div>
                <p className="m-0 line-clamp-1 text-xs text-text-secondary">
                  {extractNoteExcerpt(note.content, 80)}
                </p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
