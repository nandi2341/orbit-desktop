import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import {
  Archive,
  ArchiveRestore,
  Bold,
  Check,
  ChevronDown,
  Code2,
  Copy,
  Eye,
  FileText,
  Folder,
  Italic,
  List,
  ListOrdered,
  ListTodo,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Pencil,
  Pin,
  Plus,
  Quote,
  Redo2,
  RotateCcw,
  Star,
  Strikethrough,
  Trash2,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import { isSqlitePersistence } from '../../../services/registry.ts';
import type { NotesSaveStatus } from '../../../stores/notesStore.ts';
import type {
  EntityId,
  Note,
  NoteAccentTone,
  NoteFolder,
  NoteTag,
  UpdateNoteInput,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { createNoteAutosaveController } from '../noteAutosave.ts';
import {
  applyTextFormat,
  formatRelativeNoteTime,
  getNoteToneStyle,
  parseInlineSegments,
  parseMarkdownBlocks,
  toggleChecklistLine,
  type NoteFormatAction,
} from '../notesHelpers.ts';

interface NotesEditorPaneProps {
  note: Note | null;
  folders: readonly NoteFolder[];
  tags: readonly NoteTag[];
  saveStatus: NotesSaveStatus;
  editorExpanded: boolean;
  startInEditMode: boolean;
  nowMs: number;
  onConsumeStartInEditMode: () => void;
  onToggleExpand: () => void;
  onUpdateNote: (id: EntityId, input: UpdateNoteInput) => Promise<Note | null>;
  onToggleFavorite: (id: EntityId) => Promise<Note | null>;
  onTogglePinned: (id: EntityId) => Promise<Note | null>;
  onToggleArchive: (id: EntityId) => Promise<Note | null>;
  onDuplicate: (id: EntityId) => Promise<Note | null>;
  onMoveToTrash: (id: EntityId) => Promise<Note | null>;
  onRestore: (id: EntityId) => Promise<Note | null>;
  onDeletePermanently: (id: EntityId) => Promise<boolean>;
  onToggleTag: (noteId: EntityId, tagId: EntityId) => Promise<Note | null>;
  onCreateTag: (name: string, color: NoteAccentTone) => Promise<NoteTag | null>;
  onCreateNote: () => void;
}

const TAG_TONE_CYCLE: readonly NoteAccentTone[] = ['accent', 'secondary', 'ready', 'warning'];

const BLOCK_STYLE_OPTIONS: readonly { action: NoteFormatAction; label: string }[] = [
  { action: 'paragraph', label: 'Text' },
  { action: 'h2', label: 'Heading' },
  { action: 'h3', label: 'Subheading' },
  { action: 'bullet', label: 'Bullet list' },
  { action: 'ordered', label: 'Numbered list' },
  { action: 'checklist', label: 'Checklist' },
  { action: 'quote', label: 'Quote' },
];

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  return parseInlineSegments(text).map((segment, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (segment.type) {
      case 'bold':
        return (
          <strong key={key} className="font-semibold text-text-primary">
            {segment.text}
          </strong>
        );
      case 'italic':
        return (
          <em key={key} className="italic text-text-primary">
            {segment.text}
          </em>
        );
      case 'underline':
        return (
          <span key={key} className="underline decoration-accent/70 underline-offset-2">
            {segment.text}
          </span>
        );
      case 'strike':
        return (
          <s key={key} className="text-text-muted line-through">
            {segment.text}
          </s>
        );
      case 'code':
        return (
          <code
            key={key}
            className="rounded-sm border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-[12px] text-accent"
          >
            {segment.text}
          </code>
        );
      default:
        return <span key={key}>{segment.text}</span>;
    }
  });
}

export function NotesEditorPane({
  note,
  folders,
  tags,
  saveStatus,
  editorExpanded,
  startInEditMode,
  nowMs,
  onConsumeStartInEditMode,
  onToggleExpand,
  onUpdateNote,
  onToggleFavorite,
  onTogglePinned,
  onToggleArchive,
  onDuplicate,
  onMoveToTrash,
  onRestore,
  onDeletePermanently,
  onToggleTag,
  onCreateTag,
  onCreateNote,
}: NotesEditorPaneProps) {
  const [draftTitle, setDraftTitle] = useState(note?.title ?? '');
  const [draftContent, setDraftContent] = useState(note?.content ?? '');
  const [editMode, setEditMode] = useState<'preview' | 'write'>('preview');
  const [historyPast, setHistoryPast] = useState<string[]>([]);
  const [historyFuture, setHistoryFuture] = useState<string[]>([]);

  const [folderMenuOpen, setFolderMenuOpen] = useState(false);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [newTagDraft, setNewTagDraft] = useState('');
  const [styleMenuOpen, setStyleMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const titleInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const folderMenuRef = useRef<HTMLDivElement>(null);
  const tagMenuRef = useRef<HTMLDivElement>(null);
  const styleMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const lastNoteIdRef = useRef<EntityId | null>(note?.id ?? null);
  const onUpdateNoteRef = useRef(onUpdateNote);
  onUpdateNoteRef.current = onUpdateNote;

  const autosaveRef = useRef<ReturnType<typeof createNoteAutosaveController> | null>(null);
  if (autosaveRef.current === null) {
    autosaveRef.current = createNoteAutosaveController({
      delayMs: 260,
      onSave: (id, input) => onUpdateNoteRef.current(id, input),
    });
  }

  const activeNoteId = note?.id ?? null;
  const activeNoteRef = useRef<Note | null>(note);
  activeNoteRef.current = note;

  // Sync draft state only when the active note ID changes.
  // Flush any pending draft for the previous note instead of dropping edits.
  // Metadata updates (pin, favorite, folder, tag) on the same note leave pending edits intact.
  useEffect(() => {
    if (activeNoteId !== lastNoteIdRef.current) {
      autosaveRef.current?.flush();
      lastNoteIdRef.current = activeNoteId;

      const currentNote = activeNoteRef.current;
      setDraftTitle(currentNote?.title ?? '');
      setDraftContent(currentNote?.content ?? '');
      setHistoryPast([]);
      setHistoryFuture([]);
      setFolderMenuOpen(false);
      setTagMenuOpen(false);
      setStyleMenuOpen(false);
      setMoreMenuOpen(false);
      setConfirmDeleteOpen(false);
      setNewTagDraft('');

      if (startInEditMode && currentNote) {
        setEditMode('write');
        onConsumeStartInEditMode();
        window.requestAnimationFrame(() => {
          titleInputRef.current?.focus();
          titleInputRef.current?.select();
        });
      } else {
        setEditMode('preview');
      }
    }
  }, [activeNoteId, startInEditMode, onConsumeStartInEditMode]);

  useEffect(() => {
    const autosave = autosaveRef.current;
    return () => {
      autosave?.flush();
    };
  }, []);

  // Close popovers on outside click or Escape.
  useEffect(() => {
    const anyOpen = folderMenuOpen || tagMenuOpen || styleMenuOpen || moreMenuOpen;
    if (!anyOpen) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (folderMenuOpen && folderMenuRef.current && !folderMenuRef.current.contains(target)) {
        setFolderMenuOpen(false);
      }
      if (tagMenuOpen && tagMenuRef.current && !tagMenuRef.current.contains(target)) {
        setTagMenuOpen(false);
      }
      if (styleMenuOpen && styleMenuRef.current && !styleMenuRef.current.contains(target)) {
        setStyleMenuOpen(false);
      }
      if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setMoreMenuOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setFolderMenuOpen(false);
        setTagMenuOpen(false);
        setStyleMenuOpen(false);
        setMoreMenuOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [folderMenuOpen, tagMenuOpen, styleMenuOpen, moreMenuOpen]);

  const parsedBlocks = useMemo(() => parseMarkdownBlocks(draftContent), [draftContent]);

  function scheduleSave(noteId: EntityId, nextTitle: string, nextContent: string) {
    autosaveRef.current?.schedule(noteId, nextTitle, nextContent);
  }

  function flushSave(noteId: EntityId, nextTitle: string, nextContent: string) {
    const currentNote = activeNoteRef.current;
    autosaveRef.current?.flushDraft(
      noteId,
      nextTitle,
      nextContent,
      currentNote?.id === noteId ? currentNote.title : '',
      currentNote?.id === noteId ? currentNote.content : '',
    );
  }

  function updateContentWithHistory(nextContent: string) {
    if (!note) return;
    setHistoryPast((prev) => [...prev.slice(-24), draftContent]);
    setHistoryFuture([]);
    setDraftContent(nextContent);
    scheduleSave(note.id, draftTitle, nextContent);
  }

  function handleUndo() {
    if (!note || historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((prev) => prev.slice(0, -1));
    setHistoryFuture((prev) => [draftContent, ...prev.slice(0, 24)]);
    setDraftContent(previous);
    scheduleSave(note.id, draftTitle, previous);
  }

  function handleRedo() {
    if (!note || historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((prev) => prev.slice(1));
    setHistoryPast((prev) => [...prev.slice(-24), draftContent]);
    setDraftContent(next);
    scheduleSave(note.id, draftTitle, next);
  }

  function handleApplyFormat(action: NoteFormatAction) {
    if (!note || note.trashedAt !== null) return;
    setStyleMenuOpen(false);

    if (editMode !== 'write') {
      setEditMode('write');
      window.requestAnimationFrame(() => {
        const textarea = textareaRef.current;
        if (!textarea) return;
        const start = textarea.selectionStart ?? draftContent.length;
        const end = textarea.selectionEnd ?? draftContent.length;
        const result = applyTextFormat(draftContent, start, end, action);
        updateContentWithHistory(result.content);
        window.requestAnimationFrame(() => {
          textareaRef.current?.focus();
          textareaRef.current?.setSelectionRange(result.selectionStart, result.selectionEnd);
        });
      });
      return;
    }

    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? draftContent.length;
    const end = textarea?.selectionEnd ?? draftContent.length;
    const result = applyTextFormat(draftContent, start, end, action);
    updateContentWithHistory(result.content);
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(result.selectionStart, result.selectionEnd);
    });
  }

  function handleToggleChecklist(lineIndex: number) {
    if (!note || note.trashedAt !== null) return;
    const nextContent = toggleChecklistLine(draftContent, lineIndex);
    if (nextContent === draftContent) return;
    setHistoryPast((prev) => [...prev.slice(-24), draftContent]);
    setHistoryFuture([]);
    setDraftContent(nextContent);
    flushSave(note.id, draftTitle, nextContent);
  }

  function handleEditorKeyDown(event: ReactKeyboardEvent<HTMLTextAreaElement>) {
    if (!(event.ctrlKey || event.metaKey)) return;
    const key = event.key.toLowerCase();
    if (key === 'z' && !event.shiftKey) {
      event.preventDefault();
      handleUndo();
    } else if ((key === 'z' && event.shiftKey) || key === 'y') {
      event.preventDefault();
      handleRedo();
    } else if (key === 'b') {
      event.preventDefault();
      handleApplyFormat('bold');
    } else if (key === 'i') {
      event.preventDefault();
      handleApplyFormat('italic');
    }
  }

  async function handleCreateAndAttachTag(event: FormEvent) {
    event.preventDefault();
    if (!note) return;
    const trimmed = newTagDraft.trim();
    if (!trimmed) return;
    const tone = TAG_TONE_CYCLE[tags.length % TAG_TONE_CYCLE.length];
    const created = await onCreateTag(trimmed, tone);
    if (created && !note.tagIds.includes(created.id)) {
      await onToggleTag(note.id, created.id);
    }
    setNewTagDraft('');
  }

  if (!note) {
    return (
      <section
        aria-label="Note editor"
        className="flex min-h-[320px] min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-surface px-6 text-center"
      >
        <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl border border-border-subtle bg-bg text-text-muted">
          <FileText size={22} strokeWidth={1.6} aria-hidden="true" />
        </span>
        <div className="space-y-1">
          <h3 className="text-sm font-semibold text-text-primary">No note selected</h3>
          <p className="max-w-xs text-xs leading-relaxed text-text-muted">
            Select a note from the list or create a new one.{' '}
            {isSqlitePersistence()
              ? 'Changes are saved locally in SQLite.'
              : 'Changes stay in local in-memory preview outside the desktop app.'}
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={onCreateNote}>
          <Plus size={14} strokeWidth={2.2} aria-hidden="true" />
          <span>New note</span>
        </Button>
      </section>
    );
  }

  const currentFolder = note.folderId
    ? folders.find((folder) => folder.id === note.folderId)
    : undefined;
  const currentFolderTone = getNoteToneStyle(currentFolder?.color);
  const assignedTags = note.tagIds
    .map((id) => tags.find((tag) => tag.id === id))
    .filter((tag): tag is NoteTag => Boolean(tag));
  const isTrashed = note.trashedAt !== null;

  return (
    <section
      aria-label="Note editor"
      className="relative flex min-h-[420px] min-w-0 flex-1 flex-col bg-surface lg:min-h-0"
    >
      {/* Top action bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border-subtle px-4">
        {/* Folder selector */}
        <div ref={folderMenuRef} className="relative min-w-0">
          <button
            type="button"
            disabled={isTrashed}
            onClick={() => setFolderMenuOpen((prev) => !prev)}
            aria-expanded={folderMenuOpen}
            aria-haspopup="menu"
            aria-label="Change note folder"
            className="inline-flex h-7 max-w-[200px] items-center gap-1.5 rounded-sm px-2 text-xs font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-50"
          >
            <Folder
              size={14}
              strokeWidth={1.85}
              className={cn('shrink-0', currentFolder ? currentFolderTone.icon : 'text-text-muted')}
              aria-hidden="true"
            />
            <span className="truncate">{currentFolder ? currentFolder.name : 'No folder'}</span>
            <ChevronDown size={13} strokeWidth={1.85} className="shrink-0 text-text-muted" aria-hidden="true" />
          </button>

          {folderMenuOpen ? (
            <div
              role="menu"
              aria-label="Move note to folder"
              className="absolute left-0 z-[var(--z-header)] mt-1 w-44 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
            >
              <button
                type="button"
                role="menuitemradio"
                aria-checked={note.folderId === null}
                onClick={() => {
                  void onUpdateNote(note.id, { folderId: null });
                  setFolderMenuOpen(false);
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs',
                  note.folderId === null
                    ? 'bg-accent-soft font-medium text-text-primary'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                <span className="flex-1 truncate">No folder</span>
                {note.folderId === null ? <Check size={12} className="text-accent" aria-hidden="true" /> : null}
              </button>

              {folders.map((folder) => {
                const active = note.folderId === folder.id;
                const tone = getNoteToneStyle(folder.color);
                return (
                  <button
                    key={folder.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      void onUpdateNote(note.id, { folderId: folder.id });
                      setFolderMenuOpen(false);
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs',
                      active
                        ? 'bg-accent-soft font-medium text-text-primary'
                        : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                    )}
                  >
                    <Folder size={13} strokeWidth={1.85} className={tone.icon} aria-hidden="true" />
                    <span className="flex-1 truncate">{folder.name}</span>
                    {active ? <Check size={12} className="text-accent" aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Right status + actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            title={
              isSqlitePersistence()
                ? 'Saved locally in SQLite'
                : 'Local in-memory preview — durable SQLite runs inside the desktop app'
            }
            className={cn(
              'mr-1 inline-flex items-center gap-1 text-[11px] font-medium',
              saveStatus === 'error'
                ? 'text-danger'
                : saveStatus === 'saving'
                  ? 'text-text-muted'
                  : 'text-ready',
            )}
          >
            <Check size={12} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {saveStatus === 'saving'
                ? 'Saving…'
                : saveStatus === 'error'
                  ? 'Save failed'
                  : 'Saved'}
            </span>
          </span>

          {!isTrashed ? (
            <button
              type="button"
              onClick={() => void onToggleFavorite(note.id)}
              aria-pressed={note.favorite}
              aria-label={note.favorite ? 'Remove from favorites' : 'Add to favorites'}
              title={note.favorite ? 'Remove from favorites' : 'Add to favorites'}
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <Star
                size={15}
                strokeWidth={1.85}
                className={note.favorite ? 'fill-warning text-warning' : undefined}
                aria-hidden="true"
              />
            </button>
          ) : null}

          <button
            type="button"
            onClick={onToggleExpand}
            aria-label={editorExpanded ? 'Exit expanded editor' : 'Expand editor'}
            title={editorExpanded ? 'Exit focus view' : 'Expand editor'}
            className="hidden h-7 w-7 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring lg:inline-flex"
          >
            {editorExpanded ? (
              <Minimize2 size={14} strokeWidth={1.85} aria-hidden="true" />
            ) : (
              <Maximize2 size={14} strokeWidth={1.85} aria-hidden="true" />
            )}
          </button>

          {/* More actions */}
          <div ref={moreMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setMoreMenuOpen((prev) => !prev)}
              aria-expanded={moreMenuOpen}
              aria-haspopup="menu"
              aria-label="More note actions"
              title="More actions"
              className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-muted transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <MoreHorizontal size={15} strokeWidth={1.9} aria-hidden="true" />
            </button>

            {moreMenuOpen ? (
              <div
                role="menu"
                aria-label="Note actions"
                className="absolute right-0 z-[var(--z-header)] mt-1 w-48 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
              >
                {!isTrashed ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void onTogglePinned(note.id);
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    >
                      <Pin size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>{note.pinned ? 'Unpin note' : 'Pin note'}</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void onDuplicate(note.id);
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    >
                      <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Duplicate note</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void onToggleArchive(note.id);
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    >
                      {note.archived ? (
                        <ArchiveRestore size={13} strokeWidth={1.8} aria-hidden="true" />
                      ) : (
                        <Archive size={13} strokeWidth={1.8} aria-hidden="true" />
                      )}
                      <span>{note.archived ? 'Restore from archive' : 'Archive note'}</span>
                    </button>

                    <div className="my-1 h-px bg-border-subtle" aria-hidden="true" />

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void onMoveToTrash(note.id);
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-danger hover:bg-danger-soft"
                    >
                      <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Move to Trash</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        void onRestore(note.id);
                        setMoreMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                    >
                      <RotateCcw size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Restore note</span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMoreMenuOpen(false);
                        setConfirmDeleteOpen(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs text-danger hover:bg-danger-soft"
                    >
                      <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                      <span>Delete permanently</span>
                    </button>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Trash / Archive notices */}
      {isTrashed ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger">
          <span>This note is in Trash. Restore it to continue editing.</span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={() => void onRestore(note.id)}>
              <RotateCcw size={12} strokeWidth={2} aria-hidden="true" />
              <span>Restore</span>
            </Button>
            <Button variant="danger" size="sm" onClick={() => setConfirmDeleteOpen(true)}>
              <Trash2 size={12} strokeWidth={2} aria-hidden="true" />
              <span>Delete permanently</span>
            </Button>
          </div>
        </div>
      ) : note.archived ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-warning-border bg-warning-soft px-4 py-2 text-xs text-warning">
          <span>This note is archived.</span>
          <Button variant="secondary" size="sm" onClick={() => void onToggleArchive(note.id)}>
            <ArchiveRestore size={12} strokeWidth={2} aria-hidden="true" />
            <span>Unarchive</span>
          </Button>
        </div>
      ) : null}

      {/* Title & Metadata */}
      <div className="shrink-0 px-6 pt-5 pb-3">
        <input
          ref={titleInputRef}
          type="text"
          value={draftTitle}
          readOnly={isTrashed}
          onChange={(event) => {
            const nextTitle = event.target.value;
            setDraftTitle(nextTitle);
            scheduleSave(note.id, nextTitle, draftContent);
          }}
          onBlur={() => flushSave(note.id, draftTitle, draftContent)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              flushSave(note.id, draftTitle, draftContent);
              setEditMode('write');
              window.requestAnimationFrame(() => textareaRef.current?.focus());
            }
          }}
          placeholder="Untitled note"
          aria-label="Note title"
          className="w-full border-0 bg-transparent p-0 text-[22px] leading-tight font-bold tracking-[-0.02em] text-text-primary placeholder:text-text-muted focus-visible:outline-none lg:text-[24px]"
        />

        <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-text-muted">Edited {formatRelativeNoteTime(note.updatedAt, nowMs)}</span>

          {assignedTags.map((tag) => {
            const tone = getNoteToneStyle(tag.color);
            return (
              <span
                key={tag.id}
                className={cn(
                  'inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 text-[11px] font-medium',
                  tone.badge,
                )}
              >
                <span>{tag.name}</span>
                {!isTrashed ? (
                  <button
                    type="button"
                    onClick={() => void onToggleTag(note.id, tag.id)}
                    aria-label={`Remove tag ${tag.name}`}
                    className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-sm opacity-75 hover:opacity-100"
                  >
                    <X size={10} strokeWidth={2.4} aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            );
          })}

          {!isTrashed ? (
            <div ref={tagMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setTagMenuOpen((prev) => !prev)}
                aria-expanded={tagMenuOpen}
                aria-haspopup="dialog"
                className="inline-flex items-center gap-1 rounded-sm border border-border-subtle bg-bg/50 px-2 py-0.5 text-[11px] font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              >
                <Plus size={11} strokeWidth={2.2} aria-hidden="true" />
                <span>Tag</span>
              </button>

              {tagMenuOpen ? (
                <div
                  role="dialog"
                  aria-label="Manage note tags"
                  className="absolute left-0 z-[var(--z-header)] mt-1 w-52 rounded-md border border-border-strong bg-surface-elevated p-2 shadow-elevated"
                >
                  <div className="mb-1.5 flex max-h-36 flex-col gap-0.5 overflow-y-auto">
                    {tags.map((tag) => {
                      const assigned = note.tagIds.includes(tag.id);
                      const tone = getNoteToneStyle(tag.color);
                      return (
                        <button
                          key={tag.id}
                          type="button"
                          onClick={() => void onToggleTag(note.id, tag.id)}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-xs transition-colors duration-[var(--duration-fast)]',
                            assigned
                              ? 'bg-accent-soft font-medium text-text-primary'
                              : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                          )}
                        >
                          <span
                            className={cn('h-1.5 w-1.5 shrink-0 rounded-pill', tone.dot)}
                            aria-hidden="true"
                          />
                          <span className="flex-1 truncate">{tag.name}</span>
                          {assigned ? (
                            <Check size={12} className="text-accent" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>

                  <form
                    onSubmit={handleCreateAndAttachTag}
                    className="flex items-center gap-1 border-t border-border-subtle pt-1.5"
                  >
                    <input
                      type="text"
                      value={newTagDraft}
                      onChange={(event) => setNewTagDraft(event.target.value)}
                      placeholder="New tag…"
                      aria-label="Create new tag"
                      className="h-7 min-w-0 flex-1 rounded-sm border border-border-subtle bg-bg px-2 text-xs text-text-primary placeholder:text-text-muted focus-visible:border-accent-border focus-visible:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!newTagDraft.trim()}
                      aria-label="Add tag"
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-accent text-text-on-accent disabled:opacity-40"
                    >
                      <Plus size={13} strokeWidth={2.2} aria-hidden="true" />
                    </button>
                  </form>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* Formatting Toolbar */}
      <div
        role="toolbar"
        aria-label="Note formatting"
        className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-y border-border-subtle px-5 py-1.5"
      >
        <div className="flex flex-wrap items-center gap-0.5">
          {/* Block Style Dropdown */}
          <div ref={styleMenuRef} className="relative">
            <button
              type="button"
              disabled={isTrashed}
              onClick={() => setStyleMenuOpen((prev) => !prev)}
              aria-expanded={styleMenuOpen}
              aria-haspopup="menu"
              aria-label="Text block style"
              className="inline-flex h-7 items-center gap-1 rounded-sm px-2 text-xs font-medium text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-40"
            >
              <span>Text</span>
              <ChevronDown size={12} strokeWidth={1.9} aria-hidden="true" />
            </button>

            {styleMenuOpen ? (
              <div
                role="menu"
                aria-label="Block styles"
                className="absolute left-0 z-[var(--z-header)] mt-1 w-36 rounded-md border border-border-strong bg-surface-elevated p-1 shadow-elevated"
              >
                {BLOCK_STYLE_OPTIONS.map((option) => (
                  <button
                    key={option.action}
                    type="button"
                    role="menuitem"
                    onClick={() => handleApplyFormat(option.action)}
                    className="flex w-full items-center rounded-sm px-2.5 py-1.5 text-left text-xs text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          <span className="mx-1 h-4 w-px bg-border-subtle" aria-hidden="true" />

          <ToolbarIconButton
            label="Bold (Ctrl+B)"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('bold')}
          >
            <Bold size={14} strokeWidth={2.1} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Italic (Ctrl+I)"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('italic')}
          >
            <Italic size={14} strokeWidth={2} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Underline"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('underline')}
          >
            <Underline size={14} strokeWidth={2} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Strikethrough"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('strike')}
          >
            <Strikethrough size={14} strokeWidth={2} aria-hidden="true" />
          </ToolbarIconButton>

          <span className="mx-1 h-4 w-px bg-border-subtle" aria-hidden="true" />

          <ToolbarIconButton
            label="Bullet list"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('bullet')}
          >
            <List size={14} strokeWidth={1.9} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Numbered list"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('ordered')}
          >
            <ListOrdered size={14} strokeWidth={1.9} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Checklist"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('checklist')}
          >
            <ListTodo size={14} strokeWidth={1.9} aria-hidden="true" />
          </ToolbarIconButton>

          <span className="mx-1 h-4 w-px bg-border-subtle" aria-hidden="true" />

          <ToolbarIconButton
            label="Quote block"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('quote')}
          >
            <Quote size={14} strokeWidth={1.9} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Inline code reference"
            disabled={isTrashed}
            onClick={() => handleApplyFormat('code')}
          >
            <Code2 size={14} strokeWidth={1.9} aria-hidden="true" />
          </ToolbarIconButton>
        </div>

        <div className="flex items-center gap-1">
          {!isTrashed ? (
            <div className="mr-1 inline-flex items-center rounded-sm border border-border-subtle bg-bg/60 p-0.5">
              <button
                type="button"
                onClick={() => setEditMode('preview')}
                aria-pressed={editMode === 'preview'}
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors duration-[var(--duration-fast)]',
                  editMode === 'preview'
                    ? 'bg-surface-elevated text-text-primary shadow-card'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                <Eye size={12} strokeWidth={1.85} aria-hidden="true" />
                <span>View</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditMode('write');
                  window.requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                aria-pressed={editMode === 'write'}
                className={cn(
                  'inline-flex h-6 items-center gap-1 rounded-[4px] px-2 text-[11px] font-medium transition-colors duration-[var(--duration-fast)]',
                  editMode === 'write'
                    ? 'bg-surface-elevated text-text-primary shadow-card'
                    : 'text-text-muted hover:text-text-primary',
                )}
              >
                <Pencil size={11} strokeWidth={1.85} aria-hidden="true" />
                <span>Edit</span>
              </button>
            </div>
          ) : null}

          <ToolbarIconButton
            label="Undo (Ctrl+Z)"
            disabled={isTrashed || historyPast.length === 0}
            onClick={handleUndo}
          >
            <Undo2 size={14} strokeWidth={1.85} aria-hidden="true" />
          </ToolbarIconButton>
          <ToolbarIconButton
            label="Redo (Ctrl+Shift+Z)"
            disabled={isTrashed || historyFuture.length === 0}
            onClick={handleRedo}
          >
            <Redo2 size={14} strokeWidth={1.85} aria-hidden="true" />
          </ToolbarIconButton>
        </div>
      </div>

      {/* Editor Body */}
      <div className="flex-1 overflow-y-auto px-6 py-5">
        {editMode === 'write' && !isTrashed ? (
          <textarea
            ref={textareaRef}
            value={draftContent}
            onChange={(event) => updateContentWithHistory(event.target.value)}
            onBlur={() => flushSave(note.id, draftTitle, draftContent)}
            onKeyDown={handleEditorKeyDown}
            placeholder="Start writing… Try ## Heading, - Bullet, - [ ] Checklist, or > Quote."
            aria-label="Note content"
            className="h-full min-h-[280px] w-full resize-none border-0 bg-transparent text-[14px] leading-[1.7] text-text-primary placeholder:text-text-muted focus-visible:outline-none"
          />
        ) : (
          <div className="flex max-w-[700px] flex-col gap-3.5 text-[14px] leading-[1.65] text-text-secondary">
            {parsedBlocks.length === 0 ? (
              <button
                type="button"
                disabled={isTrashed}
                onClick={() => {
                  setEditMode('write');
                  window.requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                className="rounded-md border border-dashed border-border-subtle px-4 py-6 text-left text-xs text-text-muted transition-colors duration-[var(--duration-fast)] hover:border-accent-border hover:bg-surface-hover/50 hover:text-text-secondary disabled:pointer-events-none"
              >
                This note is empty. Click here or press Edit to start writing.
              </button>
            ) : (
              parsedBlocks.map((block, blockIdx) => {
                if (block.type === 'heading') {
                  if (block.level === 1) {
                    return (
                      <h2
                        key={`b-${blockIdx}`}
                        className="mt-2 text-lg font-bold tracking-[-0.01em] text-text-primary"
                      >
                        {renderInline(block.text, `h1-${blockIdx}`)}
                      </h2>
                    );
                  }
                  if (block.level === 2) {
                    return (
                      <h3
                        key={`b-${blockIdx}`}
                        className="mt-2 text-[15px] font-semibold tracking-[-0.01em] text-text-primary"
                      >
                        {renderInline(block.text, `h2-${blockIdx}`)}
                      </h3>
                    );
                  }
                  return (
                    <h4
                      key={`b-${blockIdx}`}
                      className="mt-1 text-sm font-semibold text-text-primary"
                    >
                      {renderInline(block.text, `h3-${blockIdx}`)}
                    </h4>
                  );
                }

                if (block.type === 'quote') {
                  return (
                    <blockquote
                      key={`b-${blockIdx}`}
                      className="m-0 rounded-md border border-border-subtle border-l-2 border-l-accent bg-surface-elevated/60 px-4 py-3 text-[13.5px] font-medium text-text-primary"
                    >
                      {renderInline(block.text, `q-${blockIdx}`)}
                    </blockquote>
                  );
                }

                if (block.type === 'bullet-list') {
                  return (
                    <ul
                      key={`b-${blockIdx}`}
                      className="m-0 flex list-disc flex-col gap-1.5 pl-5 marker:text-accent"
                    >
                      {block.items.map((item) => (
                        <li key={item.lineIndex} className="text-text-secondary">
                          {renderInline(item.text, `ul-${item.lineIndex}`)}
                        </li>
                      ))}
                    </ul>
                  );
                }

                if (block.type === 'ordered-list') {
                  return (
                    <ol
                      key={`b-${blockIdx}`}
                      className="m-0 flex list-decimal flex-col gap-1.5 pl-5 marker:text-accent"
                    >
                      {block.items.map((item) => (
                        <li key={item.lineIndex} className="text-text-secondary">
                          {renderInline(item.text, `ol-${item.lineIndex}`)}
                        </li>
                      ))}
                    </ol>
                  );
                }

                if (block.type === 'checklist') {
                  return (
                    <ul key={`b-${blockIdx}`} className="m-0 flex list-none flex-col gap-2 p-0">
                      {block.items.map((item) => (
                        <li key={item.lineIndex}>
                          <label
                            className={cn(
                              'flex items-start gap-2.5 text-[13.5px]',
                              isTrashed ? 'cursor-default' : 'cursor-pointer',
                            )}
                          >
                            <input
                              type="checkbox"
                              checked={item.checked}
                              disabled={isTrashed}
                              onChange={() => handleToggleChecklist(item.lineIndex)}
                              className="sr-only peer"
                            />
                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-colors duration-[var(--duration-fast)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring',
                                item.checked
                                  ? 'border-accent bg-accent text-text-on-accent'
                                  : 'border-border-strong bg-bg/60 hover:border-accent-border',
                              )}
                            >
                              {item.checked ? <Check size={11} strokeWidth={2.8} /> : null}
                            </span>
                            <span
                              className={cn(
                                'leading-snug',
                                item.checked ? 'text-text-muted line-through' : 'text-text-secondary',
                              )}
                            >
                              {renderInline(item.text, `chk-${item.lineIndex}`)}
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  );
                }

                return (
                  <p key={`b-${blockIdx}`} className="m-0 text-text-secondary">
                    {renderInline(block.text, `p-${blockIdx}`)}
                  </p>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Delete permanently confirmation dialog */}
      {confirmDeleteOpen ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="notes-delete-dialog-title"
          aria-describedby="notes-delete-dialog-desc"
          className="absolute inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/75 p-4"
        >
          <div className="w-full max-w-sm rounded-lg border border-border-strong bg-surface-elevated p-5 shadow-elevated">
            <h4 id="notes-delete-dialog-title" className="text-sm font-semibold text-text-primary">
              Delete note permanently?
            </h4>
            <p id="notes-delete-dialog-desc" className="mt-1.5 text-xs leading-relaxed text-text-secondary">
              &ldquo;{note.title}&rdquo; will be permanently removed
              {isSqlitePersistence()
                ? ' from local storage and cannot be restored.'
                : ' from this in-memory preview session and cannot be restored.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                autoFocus
                onClick={() => setConfirmDeleteOpen(false)}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                size="sm"
                onClick={async () => {
                  autosaveRef.current?.cancel(note.id);
                  await onDeletePermanently(note.id);
                  setConfirmDeleteOpen(false);
                }}
              >
                <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
                <span>Delete permanently</span>
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

interface ToolbarIconButtonProps {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function ToolbarIconButton({ label, disabled, onClick, children }: ToolbarIconButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring disabled:opacity-35"
    >
      {children}
    </button>
  );
}
