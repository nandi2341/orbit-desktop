import type {
  CreateNoteFolderInput,
  CreateNoteInput,
  CreateNoteTagInput,
  EntityId,
  Note,
  NoteFilter,
  NoteFolder,
  NoteTag,
  UpdateNoteInput,
} from '../../types/index.ts';
import type { NotesRepository } from '../repositories.ts';
import { mapIpcError, type IpcInvoker } from './ipc.ts';

async function call<T>(invoker: IpcInvoker, command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoker<T>(command, args);
  } catch (err) {
    throw mapIpcError(err);
  }
}

export function createSqliteNotesRepository(invoker: IpcInvoker): NotesRepository {
  return {
    list: (filter?: NoteFilter) =>
      call<Note[]>(invoker, 'notes_list', { filter: filter ?? null }),

    getById: (id: EntityId) =>
      call<Note | null>(invoker, 'notes_get', { id }),

    create: (input: CreateNoteInput) =>
      call<Note>(invoker, 'notes_create', { input }),

    update: (id: EntityId, input: UpdateNoteInput) =>
      call<Note>(invoker, 'notes_update', { id, input }),

    delete: (id: EntityId) =>
      call<void>(invoker, 'notes_delete', { id }),

    listFolders: () =>
      call<NoteFolder[]>(invoker, 'notes_list_folders'),

    createFolder: (input: CreateNoteFolderInput) =>
      call<NoteFolder>(invoker, 'notes_create_folder', { input }),

    listTags: () =>
      call<NoteTag[]>(invoker, 'notes_list_tags'),

    createTag: (input: CreateNoteTagInput) =>
      call<NoteTag>(invoker, 'notes_create_tag', { input }),
  };
}
