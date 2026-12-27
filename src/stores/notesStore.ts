import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import type {
  CreateNoteFolderInput,
  CreateNoteInput,
  CreateNoteTagInput,
  EntityId,
  IsoTimestamp,
  Note,
  NoteFolder,
  NoteTag,
  UpdateNoteInput,
} from '../types/index.ts';

export type NotesLibraryView = 'all' | 'favorites' | 'recent' | 'archived' | 'trash';
export type NotesSortOrder = 'updated' | 'title' | 'created';
export type NotesSaveStatus = 'idle' | 'saving' | 'saved' | 'error';

export interface NotesSeedNote {
  title: string;
  content: string;
  folderName: string | null;
  tagNames: readonly string[];
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  trashedMinutesAgo?: number;
  updatedMinutesAgo: number;
  createdMinutesAgo: number;
}

export interface NotesSeedData {
  folders: readonly CreateNoteFolderInput[];
  tags: readonly CreateNoteTagInput[];
  notes: readonly NotesSeedNote[];
}

interface NotesState {
  notes: Note[];
  folders: NoteFolder[];
  tags: NoteTag[];
  selectedNoteId: EntityId | null;
  libraryView: NotesLibraryView;
  selectedFolderId: EntityId | null;
  selectedTagId: EntityId | null;
  searchQuery: string;
  sortBy: NotesSortOrder;
  pinnedOnly: boolean;
  loading: boolean;
  initialized: boolean;
  saveStatus: NotesSaveStatus;
  error: string | null;
  lastCreatedNoteId: EntityId | null;

  load: (seed?: NotesSeedData, referenceNowMs?: number) => Promise<void>;
  refresh: () => Promise<void>;
  setSelectedNoteId: (id: EntityId | null) => void;
  setLibraryView: (view: NotesLibraryView) => void;
  selectFolder: (folderId: EntityId | null) => void;
  selectTag: (tagId: EntityId | null) => void;
  setSearchQuery: (query: string) => void;
  setSortBy: (sort: NotesSortOrder) => void;
  togglePinnedOnly: () => void;
  clearFilters: () => void;
  clearError: () => void;
  clearLastCreatedFlag: () => void;

  createNote: (input?: Partial<CreateNoteInput>) => Promise<Note | null>;
  updateNote: (id: EntityId, input: UpdateNoteInput) => Promise<Note | null>;
  duplicateNote: (id: EntityId) => Promise<Note | null>;
  toggleFavorite: (id: EntityId) => Promise<Note | null>;
  togglePinned: (id: EntityId) => Promise<Note | null>;
  toggleArchive: (id: EntityId) => Promise<Note | null>;
  moveToTrash: (id: EntityId) => Promise<Note | null>;
  restoreNote: (id: EntityId) => Promise<Note | null>;
  deleteNotePermanently: (id: EntityId) => Promise<boolean>;
  toggleNoteTag: (noteId: EntityId, tagId: EntityId) => Promise<Note | null>;

  createFolder: (input: CreateNoteFolderInput) => Promise<NoteFolder | null>;
  createTag: (input: CreateNoteTagInput) => Promise<NoteTag | null>;
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

function toIsoMinutesAgo(referenceNowMs: number, minutesAgo: number): IsoTimestamp {
  return new Date(referenceNowMs - minutesAgo * 60_000).toISOString();
}

function sortFolders(items: NoteFolder[]): NoteFolder[] {
  return [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

function sortTags(items: NoteTag[]): NoteTag[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name));
}

let latestRefreshId = 0;

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  folders: [],
  tags: [],
  selectedNoteId: null,
  libraryView: 'all',
  selectedFolderId: null,
  selectedTagId: null,
  searchQuery: '',
  sortBy: 'updated',
  pinnedOnly: false,
  loading: false,
  initialized: false,
  saveStatus: 'idle',
  error: null,
  lastCreatedNoteId: null,

  load: async (seed, referenceNowMs) => {
    const { initialized, loading } = get();
    if (initialized || loading) return;

    set({ loading: true, error: null });
    try {
      const services = getServices();
      const repo = services.notes;
      const allowSeed = services.persistenceMode !== 'sqlite';
      let [notes, folders, tags] = await Promise.all([
        repo.list(),
        repo.listFolders(),
        repo.listTags(),
      ]);

      if (allowSeed && notes.length === 0 && folders.length === 0 && tags.length === 0 && seed) {
        const nowMs = referenceNowMs ?? Date.now();
        const folderIdByName = new Map<string, EntityId>();
        const tagIdByName = new Map<string, EntityId>();

        for (const folderInput of seed.folders) {
          const folder = await repo.createFolder(folderInput);
          folderIdByName.set(folder.name.toLowerCase(), folder.id);
        }

        for (const tagInput of seed.tags) {
          const tag = await repo.createTag(tagInput);
          tagIdByName.set(tag.name.toLowerCase(), tag.id);
        }

        const seededNotes: Note[] = [];
        for (const noteSeed of seed.notes) {
          const folderId = noteSeed.folderName
            ? (folderIdByName.get(noteSeed.folderName.toLowerCase()) ?? null)
            : null;
          const tagIds = noteSeed.tagNames
            .map((name) => tagIdByName.get(name.toLowerCase()))
            .filter((id): id is EntityId => Boolean(id));
          const trashedAt =
            noteSeed.trashedMinutesAgo !== undefined
              ? toIsoMinutesAgo(nowMs, noteSeed.trashedMinutesAgo)
              : null;

          const created = await repo.create({
            title: noteSeed.title,
            content: noteSeed.content,
            folderId,
            tagIds,
            pinned: noteSeed.pinned,
            favorite: noteSeed.favorite,
            archived: noteSeed.archived,
            trashedAt,
          });

          // Preserve realistic relative timestamps in preview state.
          seededNotes.push({
            ...created,
            createdAt: toIsoMinutesAgo(nowMs, noteSeed.createdMinutesAgo),
            updatedAt: toIsoMinutesAgo(nowMs, noteSeed.updatedMinutesAgo),
          });
        }

        notes = seededNotes.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        });
        folders = await repo.listFolders();
        tags = await repo.listTags();
      }

      const firstActive = notes.find((note) => note.trashedAt === null && !note.archived) ?? null;

      set({
        notes,
        folders: sortFolders(folders),
        tags: sortTags(tags),
        selectedNoteId: firstActive?.id ?? notes[0]?.id ?? null,
        loading: false,
        initialized: true,
        saveStatus: 'saved',
      });
    } catch (err) {
      set({
        loading: false,
        initialized: true,
        saveStatus: 'error',
        error: formatErrorMessage(err, 'Failed to load notes.'),
      });
    }
  },

  refresh: async () => {
    const requestId = ++latestRefreshId;
    set({ loading: true, error: null });
    try {
      const repo = getServices().notes;
      const [notes, folders, tags] = await Promise.all([
        repo.list(),
        repo.listFolders(),
        repo.listTags(),
      ]);
      if (requestId !== latestRefreshId) return;
      set((state) => ({
        notes,
        folders: sortFolders(folders),
        tags: sortTags(tags),
        selectedNoteId:
          state.selectedNoteId && notes.some((note) => note.id === state.selectedNoteId)
            ? state.selectedNoteId
            : (notes.find((note) => note.trashedAt === null && !note.archived)?.id ??
              notes[0]?.id ??
              null),
        loading: false,
      }));
    } catch (err) {
      if (requestId !== latestRefreshId) return;
      set({
        loading: false,
        error: formatErrorMessage(err, 'Failed to refresh notes.'),
      });
    }
  },

  setSelectedNoteId: (id) => {
    set({ selectedNoteId: id });
  },

  setLibraryView: (view) => {
    set({
      libraryView: view,
      selectedFolderId: null,
      selectedTagId: null,
    });
  },

  selectFolder: (folderId) => {
    set({
      libraryView: 'all',
      selectedFolderId: folderId,
      selectedTagId: null,
    });
  },

  selectTag: (tagId) => {
    set((state) => ({
      libraryView: 'all',
      selectedFolderId: null,
      selectedTagId: state.selectedTagId === tagId ? null : tagId,
    }));
  },

  setSearchQuery: (query) => {
    set({ searchQuery: query });
  },

  setSortBy: (sort) => {
    set({ sortBy: sort });
  },

  togglePinnedOnly: () => {
    set((state) => ({ pinnedOnly: !state.pinnedOnly }));
  },

  clearFilters: () => {
    set({
      libraryView: 'all',
      selectedFolderId: null,
      selectedTagId: null,
      searchQuery: '',
      pinnedOnly: false,
    });
  },

  clearError: () => {
    set({ error: null });
  },

  clearLastCreatedFlag: () => {
    set({ lastCreatedNoteId: null });
  },

  createNote: async (input = {}) => {
    set({ saveStatus: 'saving', error: null });
    try {
      const state = get();
      const targetFolderId =
        input.folderId !== undefined ? input.folderId : state.selectedFolderId;
      const targetTagIds =
        input.tagIds !== undefined
          ? input.tagIds
          : state.selectedTagId
            ? [state.selectedTagId]
            : [];
      const created = await getServices().notes.create({
        title: input.title?.trim() || 'Untitled note',
        content: input.content ?? '',
        folderId: targetFolderId,
        tagIds: targetTagIds,
        pinned: input.pinned ?? false,
        favorite: input.favorite ?? state.libraryView === 'favorites',
        archived: input.archived ?? false,
        trashedAt: input.trashedAt ?? null,
      });

      set((prev) => ({
        notes: [created, ...prev.notes],
        selectedNoteId: created.id,
        lastCreatedNoteId: created.id,
        libraryView:
          prev.libraryView === 'trash' || prev.libraryView === 'archived'
            ? 'all'
            : prev.libraryView,
        searchQuery: '',
        pinnedOnly: false,
        saveStatus: 'saved',
      }));
      return created;
    } catch (err) {
      set({
        saveStatus: 'error',
        error: formatErrorMessage(err, 'Failed to create note.'),
      });
      return null;
    }
  },

  updateNote: async (id, input) => {
    set({ saveStatus: 'saving', error: null });
    try {
      const updated = await getServices().notes.update(id, input);
      set((state) => ({
        notes: state.notes.map((note) => (note.id === id ? updated : note)),
        saveStatus: 'saved',
      }));
      return updated;
    } catch (err) {
      set({
        saveStatus: 'error',
        error: formatErrorMessage(err, 'Failed to update note.'),
      });
      return null;
    }
  },

  duplicateNote: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;

    return get().createNote({
      title: `${existing.title} (Copy)`,
      content: existing.content,
      folderId: existing.folderId,
      tagIds: [...existing.tagIds],
      pinned: false,
      favorite: existing.favorite,
      archived: false,
      trashedAt: null,
    });
  },

  toggleFavorite: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;
    return get().updateNote(id, { favorite: !existing.favorite });
  },

  togglePinned: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;
    return get().updateNote(id, { pinned: !existing.pinned });
  },

  toggleArchive: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;
    return get().updateNote(id, {
      archived: !existing.archived,
      trashedAt: null,
    });
  },

  moveToTrash: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;
    return get().updateNote(id, {
      trashedAt: new Date().toISOString(),
      pinned: false,
    });
  },

  restoreNote: async (id) => {
    const existing = get().notes.find((note) => note.id === id);
    if (!existing) return null;
    return get().updateNote(id, {
      trashedAt: null,
      archived: false,
    });
  },

  deleteNotePermanently: async (id) => {
    set({ saveStatus: 'saving', error: null });
    try {
      await getServices().notes.delete(id);
      set((state) => {
        const remaining = state.notes.filter((note) => note.id !== id);
        return {
          notes: remaining,
          selectedNoteId:
            state.selectedNoteId === id ? (remaining[0]?.id ?? null) : state.selectedNoteId,
          saveStatus: 'saved',
        };
      });
      return true;
    } catch (err) {
      set({
        saveStatus: 'error',
        error: formatErrorMessage(err, 'Failed to delete note.'),
      });
      return false;
    }
  },

  toggleNoteTag: async (noteId, tagId) => {
    const existing = get().notes.find((note) => note.id === noteId);
    if (!existing) return null;
    const hasTag = existing.tagIds.includes(tagId);
    const nextTagIds = hasTag
      ? existing.tagIds.filter((id) => id !== tagId)
      : [...existing.tagIds, tagId];
    return get().updateNote(noteId, { tagIds: nextTagIds });
  },

  createFolder: async (input) => {
    set({ error: null });
    try {
      const folder = await getServices().notes.createFolder(input);
      set((state) => ({
        folders: sortFolders([...state.folders, folder]),
      }));
      return folder;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to create folder.') });
      return null;
    }
  },

  createTag: async (input) => {
    set({ error: null });
    try {
      const tag = await getServices().notes.createTag(input);
      set((state) => ({
        tags: state.tags.some((item) => item.id === tag.id)
          ? state.tags
          : sortTags([...state.tags, tag]),
      }));
      return tag;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to create tag.') });
      return null;
    }
  },
}));
