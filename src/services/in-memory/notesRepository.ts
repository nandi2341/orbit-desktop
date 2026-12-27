import type {
  CreateNoteFolderInput,
  CreateNoteInput,
  CreateNoteTagInput,
  EntityId,
  Note,
  NoteAccentTone,
  NoteFilter,
  NoteFolder,
  NoteTag,
  UpdateNoteInput,
} from '../../types/index.ts';
import { conflictError, notFoundError } from '../errors.ts';
import type { NotesRepository } from '../repositories.ts';
import {
  assertIsoTimestamp,
  cloneValue,
  createSequentialIdGenerator,
  deduplicateIds,
  defaultClock,
  normalizeStringField,
  requireNonEmptyString,
  validateOptionalNullableString,
  type InMemoryAdapterOptions,
} from './helpers.ts';

const ENTITY = 'Note';
const FOLDER_ENTITY = 'NoteFolder';
const TAG_ENTITY = 'NoteTag';

const VALID_TONES: ReadonlySet<NoteAccentTone> = new Set([
  'accent',
  'secondary',
  'ready',
  'warning',
]);

function normalizeTone(value: NoteAccentTone | undefined): NoteAccentTone {
  return value && VALID_TONES.has(value) ? value : 'accent';
}

export function createInMemoryNotesRepository(
  options: InMemoryAdapterOptions = {},
): NotesRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const store = new Map<EntityId, Note>();
  const folders = new Map<EntityId, NoteFolder>();
  const tags = new Map<EntityId, NoteTag>();

  return {
    async list(filter?: NoteFilter): Promise<Note[]> {
      const searchTerm = filter?.search?.trim().toLowerCase();

      const items = Array.from(store.values()).filter((note) => {
        if (filter?.trashed !== undefined) {
          const isTrashed = note.trashedAt !== null;
          if (isTrashed !== filter.trashed) return false;
        }
        if (filter?.archived !== undefined && note.archived !== filter.archived) {
          return false;
        }
        if (filter?.favorite !== undefined && note.favorite !== filter.favorite) {
          return false;
        }
        if (filter?.folderId !== undefined && note.folderId !== filter.folderId) {
          return false;
        }
        if (filter?.tagId !== undefined && !note.tagIds.includes(filter.tagId)) {
          return false;
        }
        if (filter?.pinned !== undefined && note.pinned !== filter.pinned) {
          return false;
        }
        if (searchTerm) {
          const matchesTitle = note.title.toLowerCase().includes(searchTerm);
          const matchesContent = note.content.toLowerCase().includes(searchTerm);
          if (!matchesTitle && !matchesContent) return false;
        }
        return true;
      });

      items.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        const timeDiff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
        if (timeDiff !== 0) return timeDiff;
        return a.id.localeCompare(b.id);
      });

      return items.map(cloneValue);
    },

    async getById(id: EntityId): Promise<Note | null> {
      const note = store.get(id);
      return note ? cloneValue(note) : null;
    },

    async create(input: CreateNoteInput): Promise<Note> {
      const title = requireNonEmptyString(ENTITY, 'title', input.title);
      const content = normalizeStringField(ENTITY, 'content', input.content, '');
      const folderId = validateOptionalNullableString(ENTITY, 'folderId', input.folderId) ?? null;
      const trashedAt =
        input.trashedAt === undefined || input.trashedAt === null
          ? null
          : assertIsoTimestamp(ENTITY, 'trashedAt', input.trashedAt);
      const timestamp = now();

      const note: Note = {
        id: generateId('note'),
        title,
        content,
        folderId,
        tagIds: deduplicateIds(input.tagIds),
        pinned: Boolean(input.pinned),
        favorite: Boolean(input.favorite),
        archived: Boolean(input.archived),
        trashedAt,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.set(note.id, note);
      return cloneValue(note);
    },

    async update(id: EntityId, input: UpdateNoteInput): Promise<Note> {
      const existing = store.get(id);
      if (!existing) throw notFoundError(ENTITY, id);

      const nextTrashedAt =
        input.trashedAt === undefined
          ? existing.trashedAt
          : input.trashedAt === null
            ? null
            : assertIsoTimestamp(ENTITY, 'trashedAt', input.trashedAt);

      const updated: Note = {
        ...existing,
        title:
          input.title !== undefined
            ? requireNonEmptyString(ENTITY, 'title', input.title)
            : existing.title,
        content:
          input.content !== undefined
            ? normalizeStringField(ENTITY, 'content', input.content)
            : existing.content,
        folderId:
          input.folderId !== undefined
            ? (validateOptionalNullableString(ENTITY, 'folderId', input.folderId) ?? null)
            : existing.folderId,
        tagIds: input.tagIds !== undefined ? deduplicateIds(input.tagIds) : [...existing.tagIds],
        pinned: input.pinned !== undefined ? Boolean(input.pinned) : existing.pinned,
        favorite: input.favorite !== undefined ? Boolean(input.favorite) : existing.favorite,
        archived: input.archived !== undefined ? Boolean(input.archived) : existing.archived,
        trashedAt: nextTrashedAt,
        updatedAt: now(),
      };

      store.set(id, updated);
      return cloneValue(updated);
    },

    async delete(id: EntityId): Promise<void> {
      if (!store.delete(id)) {
        throw notFoundError(ENTITY, id);
      }
    },

    async listFolders(): Promise<NoteFolder[]> {
      return Array.from(folders.values())
        .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
        .map(cloneValue);
    },

    async createFolder(input: CreateNoteFolderInput): Promise<NoteFolder> {
      const name = requireNonEmptyString(FOLDER_ENTITY, 'name', input.name);
      const duplicate = Array.from(folders.values()).find(
        (folder) => folder.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) {
        throw conflictError(FOLDER_ENTITY, `Folder "${name}" already exists.`, duplicate.id);
      }

      const timestamp = now();
      const folder: NoteFolder = {
        id: generateId('folder'),
        name,
        parentId: validateOptionalNullableString(FOLDER_ENTITY, 'parentId', input.parentId) ?? null,
        sortOrder: folders.size,
        color: normalizeTone(input.color),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      folders.set(folder.id, folder);
      return cloneValue(folder);
    },

    async listTags(): Promise<NoteTag[]> {
      return Array.from(tags.values())
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(cloneValue);
    },

    async createTag(input: CreateNoteTagInput): Promise<NoteTag> {
      const name = requireNonEmptyString(TAG_ENTITY, 'name', input.name);
      const duplicate = Array.from(tags.values()).find(
        (tag) => tag.name.toLowerCase() === name.toLowerCase(),
      );
      if (duplicate) {
        return cloneValue(duplicate);
      }

      const tag: NoteTag = {
        id: generateId('tag'),
        name,
        color: normalizeTone(input.color),
      };
      tags.set(tag.id, tag);
      return cloneValue(tag);
    },
  };
}
