import type { EntityId, EntityTimestamps, IsoTimestamp } from './common.ts';

export type NoteAccentTone = 'accent' | 'secondary' | 'ready' | 'warning';

export interface NoteFolder extends EntityTimestamps {
  id: EntityId;
  name: string;
  parentId: EntityId | null;
  sortOrder: number;
  color?: NoteAccentTone;
}

export interface CreateNoteFolderInput {
  name: string;
  parentId?: EntityId | null;
  color?: NoteAccentTone;
}

export interface NoteTag {
  id: EntityId;
  name: string;
  color?: NoteAccentTone;
}

export interface CreateNoteTagInput {
  name: string;
  color?: NoteAccentTone;
}

export interface Note extends EntityTimestamps {
  id: EntityId;
  title: string;
  content: string;
  folderId: EntityId | null;
  tagIds: EntityId[];
  pinned: boolean;
  favorite: boolean;
  archived: boolean;
  trashedAt: IsoTimestamp | null;
}

export interface CreateNoteInput {
  title: string;
  content?: string;
  folderId?: EntityId | null;
  tagIds?: EntityId[];
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  trashedAt?: IsoTimestamp | null;
}

export interface UpdateNoteInput {
  title?: string;
  content?: string;
  folderId?: EntityId | null;
  tagIds?: EntityId[];
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  trashedAt?: IsoTimestamp | null;
}

export interface NoteFilter {
  folderId?: EntityId | null;
  tagId?: EntityId;
  pinned?: boolean;
  favorite?: boolean;
  archived?: boolean;
  trashed?: boolean;
  search?: string;
}
