import { useState, type FormEvent } from 'react';
import {
  Archive,
  Check,
  Clock,
  FileText,
  Folder,
  FolderPlus,
  PanelLeftClose,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import type { NotesLibraryView } from '../../../stores/notesStore.ts';
import type { EntityId, NoteAccentTone, NoteFolder, NoteTag } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { getNoteToneStyle, type NotesLibraryCounts } from '../notesHelpers.ts';

interface NotesSidebarProps {
  libraryView: NotesLibraryView;
  selectedFolderId: EntityId | null;
  selectedTagId: EntityId | null;
  folders: readonly NoteFolder[];
  tags: readonly NoteTag[];
  counts: NotesLibraryCounts;
  onSelectLibraryView: (view: NotesLibraryView) => void;
  onSelectFolder: (folderId: EntityId) => void;
  onSelectTag: (tagId: EntityId) => void;
  onCreateFolder: (name: string, color: NoteAccentTone) => Promise<void>;
  onCollapse: () => void;
}

const LIBRARY_ITEMS: readonly {
  id: NotesLibraryView;
  label: string;
  Icon: typeof FileText;
}[] = [
  { id: 'all', label: 'All Notes', Icon: FileText },
  { id: 'favorites', label: 'Favorites', Icon: Star },
  { id: 'recent', label: 'Recently Edited', Icon: Clock },
  { id: 'archived', label: 'Archived', Icon: Archive },
  { id: 'trash', label: 'Trash', Icon: Trash2 },
];

const FOLDER_TONE_CYCLE: readonly NoteAccentTone[] = ['accent', 'secondary', 'ready', 'warning'];

export function NotesSidebar({
  libraryView,
  selectedFolderId,
  selectedTagId,
  folders,
  tags,
  counts,
  onSelectLibraryView,
  onSelectFolder,
  onSelectTag,
  onCreateFolder,
  onCollapse,
}: NotesSidebarProps) {
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState('');

  async function handleFolderSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = folderDraft.trim();
    if (!trimmed) return;
    const tone = FOLDER_TONE_CYCLE[folders.length % FOLDER_TONE_CYCLE.length];
    await onCreateFolder(trimmed, tone);
    setFolderDraft('');
    setCreatingFolder(false);
  }

  return (
    <aside
      aria-label="Notes library navigation"
      className="flex w-full shrink-0 flex-col border-b border-border-subtle bg-surface lg:w-[196px] lg:border-r lg:border-b-0 xl:w-[210px]"
    >
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-2.5 py-3">
        {/* LIBRARY */}
        <section aria-labelledby="notes-library-heading" className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 pb-1">
            <h3
              id="notes-library-heading"
              className="text-[11px] font-semibold tracking-[0.06em] text-text-muted uppercase"
            >
              Library
            </h3>
            <button
              type="button"
              onClick={onCollapse}
              aria-label="Collapse notes sidebar"
              title="Collapse library rail"
              className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <PanelLeftClose size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {LIBRARY_ITEMS.map(({ id, label, Icon }) => {
              const isActive =
                libraryView === id && selectedFolderId === null && selectedTagId === null;
              const count = counts[id];

              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => onSelectLibraryView(id)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isActive
                        ? 'border-accent-border bg-accent-soft font-medium text-text-primary'
                        : 'border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Icon
                      size={14}
                      strokeWidth={isActive ? 2 : 1.75}
                      className={cn(
                        'shrink-0',
                        isActive ? 'text-accent-secondary' : 'text-text-muted',
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">{label}</span>
                    <span
                      className={cn(
                        'shrink-0 text-[11px] tabular-nums',
                        isActive ? 'font-medium text-text-secondary' : 'text-text-muted',
                      )}
                    >
                      {count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="h-px w-full bg-border-subtle" aria-hidden="true" />

        {/* FOLDERS */}
        <section aria-labelledby="notes-folders-heading" className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 pb-1">
            <h3
              id="notes-folders-heading"
              className="text-[11px] font-semibold tracking-[0.06em] text-text-muted uppercase"
            >
              Folders
            </h3>
            <button
              type="button"
              onClick={() => setCreatingFolder((prev) => !prev)}
              aria-label="Create new folder"
              title="New folder"
              className="inline-flex h-6 w-6 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <FolderPlus size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          {creatingFolder ? (
            <form onSubmit={handleFolderSubmit} className="mb-1 flex items-center gap-1 px-1">
              <input
                type="text"
                value={folderDraft}
                onChange={(event) => setFolderDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setFolderDraft('');
                    setCreatingFolder(false);
                  }
                }}
                placeholder="Folder name"
                aria-label="New folder name"
                autoFocus
                className="h-7 min-w-0 flex-1 rounded-sm border border-accent-border bg-bg px-2 text-xs text-text-primary placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus-ring"
              />
              <button
                type="submit"
                aria-label="Save folder"
                disabled={!folderDraft.trim()}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-accent text-text-on-accent disabled:opacity-40"
              >
                <Check size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFolderDraft('');
                  setCreatingFolder(false);
                }}
                aria-label="Cancel folder creation"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-surface-hover hover:text-text-primary"
              >
                <X size={13} strokeWidth={2} aria-hidden="true" />
              </button>
            </form>
          ) : null}

          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {folders.map((folder) => {
              const isActive = selectedFolderId === folder.id;
              const tone = getNoteToneStyle(folder.color);
              const count = counts.byFolder[folder.id] ?? 0;

              return (
                <li key={folder.id}>
                  <button
                    type="button"
                    onClick={() => onSelectFolder(folder.id)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isActive
                        ? 'border-accent-border bg-accent-soft font-medium text-text-primary'
                        : 'border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Folder
                      size={14}
                      strokeWidth={1.85}
                      className={cn('shrink-0', tone.icon)}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">{folder.name}</span>
                    <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                      {count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <div className="h-px w-full bg-border-subtle" aria-hidden="true" />

        {/* TAGS */}
        <section aria-labelledby="notes-tags-heading" className="flex flex-col gap-1">
          <div className="flex items-center justify-between px-2 pb-1">
            <h3
              id="notes-tags-heading"
              className="text-[11px] font-semibold tracking-[0.06em] text-text-muted uppercase"
            >
              Tags
            </h3>
          </div>

          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {tags.map((tag) => {
              const isActive = selectedTagId === tag.id;
              const tone = getNoteToneStyle(tag.color);
              const count = counts.byTag[tag.id] ?? 0;

              return (
                <li key={tag.id}>
                  <button
                    type="button"
                    onClick={() => onSelectTag(tag.id)}
                    aria-current={isActive ? 'true' : undefined}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-md border px-2 py-1.5 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                      isActive
                        ? 'border-accent-border bg-accent-soft font-medium text-text-primary'
                        : 'border-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <span
                      className={cn('h-1.5 w-1.5 shrink-0 rounded-pill', tone.dot)}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">{tag.name}</span>
                    <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                      {count}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </aside>
  );
}
