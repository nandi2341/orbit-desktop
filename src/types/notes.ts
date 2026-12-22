import type { EntityId, EntityTimestamps } from './common.ts';

export interface NoteFolder extends EntityTimestamps {
  id: EntityId;
  name: string;
  parentId: EntityId | null;
  sortOrder: number;
}

export interface NoteTag {
  id: EntityId;
  name: string;
}

export interface Note extends EntityTimestamps {
  id: EntityId;
  title: string;
  content: string;
  folderId: EntityId | null;
  tagIds: EntityId[];
  pinned: boolean;
}

export interface CreateNoteInput {
  title: string;
  content?: string;
  folderId?: EntityId | null;
  tagIds?: EntityId[];
  pinned?: boolean;
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  folderId?: EntityId | null;
  tagIds?: EntityId[];
  pinned?: boolean;
}

export interface NoteFilter {
  folderId?: EntityId | null;
  tagId?: EntityId;
  pinned?: boolean;
  search?: string;
}
