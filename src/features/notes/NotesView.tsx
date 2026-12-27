import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { Badge } from '../../components/ui/index.ts';
import { isSqlitePersistence } from '../../services/registry.ts';
import { useNotesStore } from '../../stores/notesStore.ts';
import { NotesEditorPane } from './components/NotesEditorPane.tsx';
import { NotesListPane } from './components/NotesListPane.tsx';
import { NotesSidebar } from './components/NotesSidebar.tsx';
import {
  computeLibraryCounts,
  filterAndSortNotes,
  getActiveListTitle,
} from './notesHelpers.ts';
import { NOTES_PREVIEW_SEED } from './notesPreviewData.ts';

/**
 * ORBIT Notes workspace (Phase 3.1).
 *
 * Implements the approved three-pane layout from `design/reference/03-notes/notes.jpg`
 * (Library/Folders/Tags rail, Notes list & search, and Note editor/toolbar) backed by
 * the existing `ServiceRegistry` -> `NotesRepository` in-memory adapter.
 */
export function NotesView() {
  const notes = useNotesStore((state) => state.notes);
  const folders = useNotesStore((state) => state.folders);
  const tags = useNotesStore((state) => state.tags);
  const selectedNoteId = useNotesStore((state) => state.selectedNoteId);
  const libraryView = useNotesStore((state) => state.libraryView);
  const selectedFolderId = useNotesStore((state) => state.selectedFolderId);
  const selectedTagId = useNotesStore((state) => state.selectedTagId);
  const searchQuery = useNotesStore((state) => state.searchQuery);
  const sortBy = useNotesStore((state) => state.sortBy);
  const pinnedOnly = useNotesStore((state) => state.pinnedOnly);
  const loading = useNotesStore((state) => state.loading);
  const saveStatus = useNotesStore((state) => state.saveStatus);
  const error = useNotesStore((state) => state.error);
  const lastCreatedNoteId = useNotesStore((state) => state.lastCreatedNoteId);

  const load = useNotesStore((state) => state.load);
  const setSelectedNoteId = useNotesStore((state) => state.setSelectedNoteId);
  const setLibraryView = useNotesStore((state) => state.setLibraryView);
  const selectFolder = useNotesStore((state) => state.selectFolder);
  const selectTag = useNotesStore((state) => state.selectTag);
  const setSearchQuery = useNotesStore((state) => state.setSearchQuery);
  const setSortBy = useNotesStore((state) => state.setSortBy);
  const togglePinnedOnly = useNotesStore((state) => state.togglePinnedOnly);
  const clearFilters = useNotesStore((state) => state.clearFilters);
  const clearError = useNotesStore((state) => state.clearError);
  const clearLastCreatedFlag = useNotesStore((state) => state.clearLastCreatedFlag);
  const createNote = useNotesStore((state) => state.createNote);
  const updateNote = useNotesStore((state) => state.updateNote);
  const duplicateNote = useNotesStore((state) => state.duplicateNote);
  const toggleFavorite = useNotesStore((state) => state.toggleFavorite);
  const togglePinned = useNotesStore((state) => state.togglePinned);
  const toggleArchive = useNotesStore((state) => state.toggleArchive);
  const moveToTrash = useNotesStore((state) => state.moveToTrash);
  const restoreNote = useNotesStore((state) => state.restoreNote);
  const deleteNotePermanently = useNotesStore((state) => state.deleteNotePermanently);
  const toggleNoteTag = useNotesStore((state) => state.toggleNoteTag);
  const createFolder = useNotesStore((state) => state.createFolder);
  const createTag = useNotesStore((state) => state.createTag);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [editorExpanded, setEditorExpanded] = useState(false);
  const [referenceNowMs] = useState(() => Date.now());

  useEffect(() => {
    void load(NOTES_PREVIEW_SEED, referenceNowMs);
  }, [load, referenceNowMs]);

  useEffect(() => {
    if (!editorExpanded) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setEditorExpanded(false);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [editorExpanded]);

  const counts = useMemo(
    () => computeLibraryCounts(notes, referenceNowMs),
    [notes, referenceNowMs],
  );

  const visibleNotes = useMemo(
    () =>
      filterAndSortNotes(notes, {
        libraryView,
        selectedFolderId,
        selectedTagId,
        searchQuery,
        pinnedOnly,
        sortBy,
        folders,
        tags,
        nowMs: referenceNowMs,
      }),
    [
      notes,
      libraryView,
      selectedFolderId,
      selectedTagId,
      searchQuery,
      pinnedOnly,
      sortBy,
      folders,
      tags,
      referenceNowMs,
    ],
  );

  const selectedFolder = useMemo(
    () => folders.find((folder) => folder.id === selectedFolderId),
    [folders, selectedFolderId],
  );

  const selectedTag = useMemo(
    () => tags.find((tag) => tag.id === selectedTagId),
    [tags, selectedTagId],
  );

  const listTitle = getActiveListTitle(libraryView, selectedFolder, selectedTag);

  const activeNote = useMemo(() => {
    if (visibleNotes.length === 0) return null;
    if (selectedNoteId) {
      const matchInVisible = visibleNotes.find((note) => note.id === selectedNoteId);
      if (matchInVisible) return matchInVisible;
    }
    return visibleNotes[0];
  }, [visibleNotes, selectedNoteId]);

  const showSidebar = !editorExpanded && !sidebarCollapsed;
  const showListPane = !editorExpanded;

  return (
    <div className="flex w-full max-w-[1280px] min-w-0 flex-col gap-3 lg:h-[calc(100vh-var(--shell-header-height)-var(--shell-footer-height)-2rem)] lg:min-h-[540px]">
      {/* Notes Workspace Header */}
      <header className="flex shrink-0 flex-wrap items-end justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em] text-text-primary">
              Notes
            </h2>
            <Badge tone="neutral" className="text-[11px]">
              {isSqlitePersistence() ? 'Local SQLite' : 'In-memory preview'}
            </Badge>
          </div>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            Capture your ideas and pick up where you left off.
          </p>
        </div>
      </header>

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-2 rounded-md border border-danger-border bg-danger-soft px-3.5 py-2 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={14} strokeWidth={2} aria-hidden="true" />
            <span>{error}</span>
          </span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="inline-flex h-5 w-5 items-center justify-center rounded-sm hover:bg-surface-hover"
          >
            <X size={13} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Three-Pane Notes Container */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card lg:flex-row">
        {loading && notes.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-20 text-xs text-text-muted">
            Loading notes workspace…
          </div>
        ) : (
          <>
            {showSidebar ? (
              <NotesSidebar
                libraryView={libraryView}
                selectedFolderId={selectedFolderId}
                selectedTagId={selectedTagId}
                folders={folders}
                tags={tags}
                counts={counts}
                onSelectLibraryView={setLibraryView}
                onSelectFolder={selectFolder}
                onSelectTag={selectTag}
                onCreateFolder={async (name, color) => {
                  await createFolder({ name, color });
                }}
                onCollapse={() => setSidebarCollapsed(true)}
              />
            ) : null}

            {showListPane ? (
              <NotesListPane
                listTitle={listTitle}
                notes={visibleNotes}
                folders={folders}
                selectedNoteId={activeNote?.id ?? null}
                searchQuery={searchQuery}
                sortBy={sortBy}
                pinnedOnly={pinnedOnly}
                sidebarCollapsed={sidebarCollapsed}
                isTrashView={libraryView === 'trash'}
                nowMs={referenceNowMs}
                onExpandSidebar={() => setSidebarCollapsed(false)}
                onSearchChange={setSearchQuery}
                onCreateNote={() => void createNote()}
                onSelectNote={setSelectedNoteId}
                onSortChange={setSortBy}
                onTogglePinnedOnly={togglePinnedOnly}
                onClearFilters={clearFilters}
              />
            ) : null}

            <NotesEditorPane
              note={activeNote}
              folders={folders}
              tags={tags}
              saveStatus={saveStatus}
              editorExpanded={editorExpanded}
              startInEditMode={Boolean(activeNote && lastCreatedNoteId === activeNote.id)}
              nowMs={referenceNowMs}
              onConsumeStartInEditMode={clearLastCreatedFlag}
              onToggleExpand={() => setEditorExpanded((prev) => !prev)}
              onUpdateNote={updateNote}
              onToggleFavorite={toggleFavorite}
              onTogglePinned={togglePinned}
              onToggleArchive={toggleArchive}
              onDuplicate={duplicateNote}
              onMoveToTrash={moveToTrash}
              onRestore={restoreNote}
              onDeletePermanently={deleteNotePermanently}
              onToggleTag={toggleNoteTag}
              onCreateTag={async (name, color) => createTag({ name, color })}
              onCreateNote={() => void createNote()}
            />
          </>
        )}
      </div>
    </div>
  );
}
