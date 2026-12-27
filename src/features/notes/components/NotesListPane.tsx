import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  FileText,
  PanelLeftOpen,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { NotesSortOrder } from '../../../stores/notesStore.ts';
import type { EntityId, Note, NoteFolder } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { extractNoteExcerpt, formatRelativeNoteTime } from '../notesHelpers.ts';

interface NotesListPaneProps {
  listTitle: string;
  notes: readonly Note[];
  folders: readonly NoteFolder[];
  selectedNoteId: EntityId | null;
  searchQuery: string;
  sortBy: NotesSortOrder;
  pinnedOnly: boolean;
  sidebarCollapsed: boolean;
  isTrashView: boolean;
  nowMs: number;
  onExpandSidebar: () => void;
  onSearchChange: (value: string) => void;
  onCreateNote: () => void;
  onSelectNote: (id: EntityId) => void;
  onSortChange: (sort: NotesSortOrder) => void;
  onTogglePinnedOnly: () => void;
  onClearFilters: () => void;
}

const SORT_OPTIONS: readonly { value: NotesSortOrder; label: string }[] = [
  { value: 'updated', label: 'Recently edited' },
  { value: 'created', label: 'Date created' },
  { value: 'title', label: 'Title (A–Z)' },
];

export function NotesListPane({
  listTitle,
  notes,
  folders,
  selectedNoteId,
  searchQuery,
  sortBy,
  pinnedOnly,
  sidebarCollapsed,
  isTrashView,
  nowMs,
  onExpandSidebar,
  onSearchChange,
  onCreateNote,
  onSelectNote,
  onSortChange,
  onTogglePinnedOnly,
  onClearFilters,
}: NotesListPaneProps) {
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortMenuRef = useRef<HTMLDivElement>(null);

  const folderNameById = new Map(folders.map((folder) => [folder.id, folder.name]));

  useEffect(() => {
    if (!sortMenuOpen) return;
    function handlePointerDown(event: PointerEvent) {
      if (sortMenuRef.current && !sortMenuRef.current.contains(event.target as Node)) {
        setSortMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setSortMenuOpen(false);
    }
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [sortMenuOpen]);

  const hasSearch = searchQuery.trim().length > 0;

  return (
    <section
      aria-label="Notes list"
      className="flex min-h-[260px] w-full shrink-0 flex-col border-b border-border-subtle bg-bg/40 lg:min-h-0 lg:w-[270px] lg:border-r lg:border-b-0 xl:w-[300px]"
    >
      {/* Search + New Note bar */}
      <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2.5">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search
            size={14}
            strokeWidth={1.85}
            className="pointer-events-none absolute left-2.5 text-text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search notes"
            aria-label="Search notes"
            className="h-8 w-full rounded-md border border-border-subtle bg-surface pr-7 pl-8 text-xs text-text-primary placeholder:text-text-muted transition-colors duration-[var(--duration-fast)] hover:border-border-strong focus-visible:border-accent-border focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
          />
          {hasSearch ? (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
            >
              <X size={12} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={onCreateNote}
          className="h-8 px-2.5 text-xs font-semibold"
          aria-label="Create new note"
        >
          <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>New note</span>
        </Button>
      </div>

      {/* Sub-header with active filter title + sort/filter icons */}
      <div className="flex items-center justify-between gap-2 px-3 pt-2.5 pb-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={onExpandSidebar}
              aria-label="Expand notes sidebar"
              title="Show library rail"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <PanelLeftOpen size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          ) : null}
          <h3 className="truncate text-xs font-semibold text-text-primary">{listTitle}</h3>
          <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
            ({notes.length})
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {!isTrashView ? (
            <button
              type="button"
              onClick={onTogglePinnedOnly}
              aria-pressed={pinnedOnly}
              aria-label={pinnedOnly ? 'Show all notes' : 'Filter pinned notes'}
              title={pinnedOnly ? 'Showing pinned only' : 'Show pinned only'}
              className={cn(
                'inline-flex h-6 w-6 items-center justify-center rounded-sm border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                pinnedOnly
                  ? 'border-accent-border bg-accent-soft text-accent'
                  : 'border-transparent text-text-muted hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <SlidersHorizontal size={13} strokeWidth={1.85} aria-hidden="true" />
            </button>
          ) : null}

          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setSortMenuOpen((prev) => !prev)}
              aria-expanded={sortMenuOpen}
              aria-haspopup="menu"
              aria-label="Sort notes"
              title="Sort notes"
              className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <ArrowUpDown size={13} strokeWidth={1.85} aria-hidden="true" />
            </button>

            {sortMenuOpen ? (
              <div
                role="menu"
                aria-label="Sort order"
                className="absolute right-0 z-[var(--z-header)] mt-1 w-40 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
              >
                {SORT_OPTIONS.map((option) => {
                  const active = sortBy === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onSortChange(option.value);
                        setSortMenuOpen(false);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs transition-colors duration-[var(--duration-fast)]',
                        active
                          ? 'bg-accent-soft font-medium text-text-primary'
                          : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                      )}
                    >
                      <span>{option.label}</span>
                      {active ? (
                        <span className="h-1.5 w-1.5 rounded-pill bg-accent" aria-hidden="true" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Scrollable list */}
      <div className="flex-1 overflow-y-auto px-2.5 pt-1 pb-2.5">
        {notes.length === 0 ? (
          <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2.5 px-4 text-center">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border-subtle bg-surface text-text-muted">
              <FileText size={18} strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <p className="text-xs font-medium text-text-primary">
                {hasSearch
                  ? `No notes match "${searchQuery.trim()}"`
                  : pinnedOnly
                    ? 'No pinned notes here'
                    : isTrashView
                      ? 'Trash is empty'
                      : 'No notes in this view'}
              </p>
              <p className="text-[11px] leading-relaxed text-text-muted">
                {hasSearch
                  ? 'Try another keyword or clear your search filter.'
                  : pinnedOnly
                    ? 'Pin important notes to keep them at the top.'
                    : isTrashView
                      ? 'Notes moved to Trash appear here before permanent deletion.'
                      : 'Create a note to capture ideas locally in this preview workspace.'}
              </p>
            </div>
            {hasSearch || pinnedOnly ? (
              <Button variant="secondary" size="sm" onClick={onClearFilters}>
                Clear filters
              </Button>
            ) : !isTrashView ? (
              <Button variant="secondary" size="sm" onClick={onCreateNote}>
                <Plus size={13} strokeWidth={2} aria-hidden="true" />
                <span>Create note</span>
              </Button>
            ) : null}
          </div>
        ) : (
          <ul role="listbox" aria-label={listTitle} className="m-0 flex list-none flex-col gap-1 p-0">
            {notes.map((note) => {
              const isSelected = note.id === selectedNoteId;
              const folderName = note.folderId ? folderNameById.get(note.folderId) : null;
              const timeLabel = formatRelativeNoteTime(note.updatedAt, nowMs);
              const excerpt = extractNoteExcerpt(note.content);

              return (
                <li key={note.id} role="option" aria-selected={isSelected}>
                  <button
                    type="button"
                    onClick={() => onSelectNote(note.id)}
                    className={cn(
                      'group flex w-full flex-col gap-1.5 rounded-md border px-3 py-2.5 text-left transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isSelected
                        ? 'border-accent-border bg-accent-soft shadow-card'
                        : 'border-transparent border-b-border-subtle bg-transparent hover:bg-surface-hover',
                    )}
                  >
                    <div className="flex w-full items-start justify-between gap-2">
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-[13px] font-semibold',
                          isSelected ? 'text-text-primary' : 'text-text-primary',
                        )}
                      >
                        {note.title}
                      </span>
                      {(note.pinned || note.favorite) ? (
                        <span className="flex shrink-0 items-center gap-1 pt-0.5">
                          {note.pinned ? (
                            <Pin
                              size={12}
                              strokeWidth={2}
                              className="text-accent"
                              aria-label="Pinned"
                            />
                          ) : null}
                          {note.favorite ? (
                            <Star
                              size={12}
                              strokeWidth={1.8}
                              className="fill-warning text-warning"
                              aria-label="Favorite"
                            />
                          ) : null}
                        </span>
                      ) : null}
                    </div>

                    <p className="line-clamp-2 text-[12px] leading-snug text-text-secondary">
                      {excerpt}
                    </p>

                    <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
                      <span
                        className={cn(
                          'shrink-0',
                          isSelected ? 'font-medium text-accent' : 'text-text-muted',
                        )}
                      >
                        {timeLabel}
                      </span>
                      {folderName ? (
                        <>
                          <span className="text-text-muted" aria-hidden="true">
                            ·
                          </span>
                          <span className="truncate text-text-muted">{folderName}</span>
                        </>
                      ) : null}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
