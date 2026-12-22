import type {
  CreateNoteInput,
  EntityId,
  Note,
  NoteFilter,
  UpdateNoteInput,
} from '../../types/index.ts';
import { notFoundError } from '../errors.ts';
import type { NotesRepository } from '../repositories.ts';
import {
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

export function createInMemoryNotesRepository(
  options: InMemoryAdapterOptions = {},
): NotesRepository {
  const now = options.now ?? defaultClock;
  const generateId = options.generateId ?? createSequentialIdGenerator();
  const store = new Map<EntityId, Note>();

  return {
    async list(filter?: NoteFilter): Promise<Note[]> {
      const searchTerm = filter?.search?.trim().toLowerCase();

      const items = Array.from(store.values()).filter((note) => {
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
      const timestamp = now();

      const note: Note = {
        id: generateId('note'),
        title,
        content,
        folderId,
        tagIds: deduplicateIds(input.tagIds),
        pinned: Boolean(input.pinned),
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      store.set(note.id, note);
      return cloneValue(note);
    },

    async update(id: EntityId, input: UpdateNoteInput): Promise<Note> {
      const existing = store.get(id);
      if (!existing) throw notFoundError(ENTITY, id);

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
  };
}
