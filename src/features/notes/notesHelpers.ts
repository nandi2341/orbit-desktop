import type { NotesLibraryView, NotesSortOrder } from '../../stores/notesStore.ts';
import type { EntityId, Note, NoteAccentTone, NoteFolder, NoteTag } from '../../types/index.ts';

export const RECENT_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface NoteToneStyle {
  dot: string;
  icon: string;
  badge: string;
}

/**
 * Maps semantic tone identifiers to CSS-token-backed Tailwind utility classes.
 * Zero hardcoded hex colors — works automatically across Dark and Light themes.
 */
export const NOTE_TONE_STYLES: Record<NoteAccentTone, NoteToneStyle> = {
  accent: {
    dot: 'bg-accent',
    icon: 'text-accent',
    badge: 'bg-accent-soft border-accent-border text-accent',
  },
  secondary: {
    dot: 'bg-accent-secondary',
    icon: 'text-accent-secondary',
    badge: 'bg-accent-secondary-soft border-accent-secondary-border text-accent-secondary',
  },
  ready: {
    dot: 'bg-ready',
    icon: 'text-ready',
    badge: 'bg-ready-soft border-ready-border text-ready',
  },
  warning: {
    dot: 'bg-warning',
    icon: 'text-warning',
    badge: 'bg-warning-soft border-warning-border text-warning',
  },
};

export function getNoteToneStyle(tone: NoteAccentTone | undefined): NoteToneStyle {
  return NOTE_TONE_STYLES[tone ?? 'accent'];
}

export function formatRelativeNoteTime(iso: string, nowMs: number = Date.now()): string {
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return 'Unknown';

  const diffMs = Math.max(0, nowMs - timestamp);
  const diffMin = Math.floor(diffMs / 60_000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin} min ago`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';

  const date = new Date(timestamp);
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function extractNoteExcerpt(content: string, maxLength = 96): string {
  const flattened = content
    .split(/\r?\n/)
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,6}\s+/, '')
        .replace(/^>\s*/, '')
        .replace(/^[-*]\s+\[[ xX]\]\s+/, '')
        .replace(/^[-*]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/`([^`]+)`/g, '$1'),
    )
    .filter((line) => line.length > 0)
    .join(' ');

  if (!flattened) return 'Empty note — start writing your ideas.';
  if (flattened.length <= maxLength) return flattened;
  return `${flattened.slice(0, maxLength - 1).trimEnd()}…`;
}

export interface NotesLibraryCounts {
  all: number;
  favorites: number;
  recent: number;
  archived: number;
  trash: number;
  byFolder: Record<EntityId, number>;
  byTag: Record<EntityId, number>;
}

export function computeLibraryCounts(
  notes: readonly Note[],
  nowMs: number = Date.now(),
): NotesLibraryCounts {
  const byFolder: Record<EntityId, number> = {};
  const byTag: Record<EntityId, number> = {};
  let all = 0;
  let favorites = 0;
  let recent = 0;
  let archived = 0;
  let trash = 0;

  for (const note of notes) {
    if (note.trashedAt !== null) {
      trash += 1;
      continue;
    }

    if (note.favorite) {
      favorites += 1;
    }

    if (note.archived) {
      archived += 1;
      continue;
    }

    all += 1;
    const updatedMs = Date.parse(note.updatedAt);
    if (!Number.isNaN(updatedMs) && nowMs - updatedMs <= RECENT_WINDOW_MS) {
      recent += 1;
    }

    if (note.folderId) {
      byFolder[note.folderId] = (byFolder[note.folderId] ?? 0) + 1;
    }
    for (const tagId of note.tagIds) {
      byTag[tagId] = (byTag[tagId] ?? 0) + 1;
    }
  }

  return { all, favorites, recent, archived, trash, byFolder, byTag };
}

export interface FilterNotesOptions {
  libraryView: NotesLibraryView;
  selectedFolderId: EntityId | null;
  selectedTagId: EntityId | null;
  searchQuery: string;
  pinnedOnly: boolean;
  sortBy: NotesSortOrder;
  folders: readonly NoteFolder[];
  tags: readonly NoteTag[];
  nowMs?: number;
}

export function filterAndSortNotes(notes: readonly Note[], options: FilterNotesOptions): Note[] {
  const nowMs = options.nowMs ?? Date.now();
  const search = options.searchQuery.trim().toLowerCase();
  const folderNameById = new Map(options.folders.map((folder) => [folder.id, folder.name]));
  const tagNameById = new Map(options.tags.map((tag) => [tag.id, tag.name]));

  const filtered = notes.filter((note) => {
    const isTrashed = note.trashedAt !== null;

    if (options.libraryView === 'trash') {
      if (!isTrashed) return false;
    } else if (options.libraryView === 'archived') {
      if (isTrashed || !note.archived) return false;
    } else if (options.libraryView === 'favorites') {
      if (isTrashed || !note.favorite) return false;
    } else if (options.libraryView === 'recent') {
      if (isTrashed || note.archived) return false;
      const updatedMs = Date.parse(note.updatedAt);
      if (Number.isNaN(updatedMs) || nowMs - updatedMs > RECENT_WINDOW_MS) return false;
    } else {
      if (isTrashed || note.archived) return false;
    }

    if (options.selectedFolderId !== null && note.folderId !== options.selectedFolderId) {
      return false;
    }

    if (options.selectedTagId !== null && !note.tagIds.includes(options.selectedTagId)) {
      return false;
    }

    if (options.pinnedOnly && !note.pinned) {
      return false;
    }

    if (search) {
      const folderName = note.folderId ? (folderNameById.get(note.folderId) ?? '') : '';
      const tagNames = note.tagIds.map((id) => tagNameById.get(id) ?? '').join(' ');
      const haystack = `${note.title}\n${note.content}\n${folderName}\n${tagNames}`.toLowerCase();
      if (!haystack.includes(search)) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    if (options.libraryView !== 'trash' && a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }

    if (options.sortBy === 'title') {
      return a.title.localeCompare(b.title);
    }

    if (options.sortBy === 'created') {
      const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt);
      if (diff !== 0) return diff;
    } else {
      const diff = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
      if (diff !== 0) return diff;
    }

    return a.id.localeCompare(b.id);
  });

  return filtered;
}

export function getActiveListTitle(
  libraryView: NotesLibraryView,
  selectedFolder: NoteFolder | undefined,
  selectedTag: NoteTag | undefined,
): string {
  if (selectedFolder) return selectedFolder.name;
  if (selectedTag) return selectedTag.name;

  switch (libraryView) {
    case 'favorites':
      return 'Favorites';
    case 'recent':
      return 'Recently Edited';
    case 'archived':
      return 'Archived';
    case 'trash':
      return 'Trash';
    default:
      return 'All Notes';
  }
}

export type InlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'italic'; text: string }
  | { type: 'underline'; text: string }
  | { type: 'strike'; text: string }
  | { type: 'code'; text: string };

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|`[^`]+`|\*[^*]+\*)/g;

export function parseInlineSegments(text: string): InlineSegment[] {
  const segments: InlineSegment[] = [];
  let lastIndex = 0;

  for (const match of text.matchAll(INLINE_TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > lastIndex) {
      segments.push({ type: 'text', text: text.slice(lastIndex, index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (token.startsWith('__') && token.endsWith('__')) {
      segments.push({ type: 'underline', text: token.slice(2, -2) });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      segments.push({ type: 'strike', text: token.slice(2, -2) });
    } else if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ type: 'code', text: token.slice(1, -1) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      segments.push({ type: 'italic', text: token.slice(1, -1) });
    } else {
      segments.push({ type: 'text', text: token });
    }
    lastIndex = index + token.length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text }];
}

export type NoteBlock =
  | { type: 'heading'; level: 1 | 2 | 3; text: string; lineIndex: number }
  | { type: 'paragraph'; text: string; lineIndex: number }
  | { type: 'quote'; text: string; lineIndex: number }
  | { type: 'bullet-list'; items: { text: string; lineIndex: number }[] }
  | { type: 'ordered-list'; items: { text: string; lineIndex: number }[] }
  | { type: 'checklist'; items: { text: string; checked: boolean; lineIndex: number }[] };

export function parseMarkdownBlocks(content: string): NoteBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: NoteBlock[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const checklistMatch = rawLine.match(/^\s*[-*]\s+\[([ xX])\]\s*(.*)$/);
    if (checklistMatch) {
      const item = {
        text: checklistMatch[2],
        checked: checklistMatch[1].toLowerCase() === 'x',
        lineIndex: i,
      };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'checklist') {
        prev.items.push(item);
      } else {
        blocks.push({ type: 'checklist', items: [item] });
      }
      continue;
    }

    const bulletMatch = rawLine.match(/^\s*[-*]\s+(.*)$/);
    if (bulletMatch) {
      const item = { text: bulletMatch[1], lineIndex: i };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'bullet-list') {
        prev.items.push(item);
      } else {
        blocks.push({ type: 'bullet-list', items: [item] });
      }
      continue;
    }

    const orderedMatch = rawLine.match(/^\s*\d+\.\s+(.*)$/);
    if (orderedMatch) {
      const item = { text: orderedMatch[1], lineIndex: i };
      const prev = blocks[blocks.length - 1];
      if (prev && prev.type === 'ordered-list') {
        prev.items.push(item);
      } else {
        blocks.push({ type: 'ordered-list', items: [item] });
      }
      continue;
    }

    const headingMatch = rawLine.match(/^(#{1,3})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3;
      blocks.push({ type: 'heading', level, text: headingMatch[2], lineIndex: i });
      continue;
    }

    const quoteMatch = rawLine.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      blocks.push({ type: 'quote', text: quoteMatch[1], lineIndex: i });
      continue;
    }

    blocks.push({ type: 'paragraph', text: trimmed, lineIndex: i });
  }

  return blocks;
}

export function toggleChecklistLine(content: string, lineIndex: number): string {
  const lines = content.split(/\r?\n/);
  const target = lines[lineIndex];
  if (target === undefined) return content;

  if (/^(\s*[-*]\s+\[) (\]\s*.*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*]\s+\[) (\]\s*.*)$/, '$1x$2');
    return lines.join('\n');
  }
  if (/^(\s*[-*]\s+\[)[xX](\]\s*.*)$/.test(target)) {
    lines[lineIndex] = target.replace(/^(\s*[-*]\s+\[)[xX](\]\s*.*)$/, '$1 $2');
    return lines.join('\n');
  }

  return content;
}

export type NoteFormatAction =
  | 'paragraph'
  | 'h2'
  | 'h3'
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strike'
  | 'bullet'
  | 'ordered'
  | 'checklist'
  | 'quote'
  | 'code';

export interface FormatResult {
  content: string;
  selectionStart: number;
  selectionEnd: number;
}

function prefixSelectedLines(
  content: string,
  selectionStart: number,
  selectionEnd: number,
  prefix: string,
): FormatResult {
  const lineStart = content.lastIndexOf('\n', Math.max(0, selectionStart - 1)) + 1;
  const lineEndRaw = content.indexOf('\n', selectionEnd);
  const lineEnd = lineEndRaw === -1 ? content.length : lineEndRaw;

  const block = content.slice(lineStart, lineEnd);
  const updatedBlock = block
    .split('\n')
    .map((line) => {
      const cleaned = line.replace(/^(#{1,3}\s+|>\s?|[-*]\s+\[[ xX]\]\s+|[-*]\s+|\d+\.\s+)/, '');
      return `${prefix}${cleaned}`;
    })
    .join('\n');

  const nextContent = content.slice(0, lineStart) + updatedBlock + content.slice(lineEnd);
  return {
    content: nextContent,
    selectionStart: lineStart,
    selectionEnd: lineStart + updatedBlock.length,
  };
}

export function applyTextFormat(
  content: string,
  selectionStart: number,
  selectionEnd: number,
  action: NoteFormatAction,
): FormatResult {
  const start = Math.max(0, Math.min(selectionStart, content.length));
  const end = Math.max(start, Math.min(selectionEnd, content.length));
  const selected = content.slice(start, end);

  switch (action) {
    case 'paragraph':
      return prefixSelectedLines(content, start, end, '');
    case 'h2':
      return prefixSelectedLines(content, start, end, '## ');
    case 'h3':
      return prefixSelectedLines(content, start, end, '### ');
    case 'bullet':
      return prefixSelectedLines(content, start, end, '- ');
    case 'ordered':
      return prefixSelectedLines(content, start, end, '1. ');
    case 'checklist':
      return prefixSelectedLines(content, start, end, '- [ ] ');
    case 'quote':
      return prefixSelectedLines(content, start, end, '> ');
    case 'bold': {
      const inner = selected || 'bold text';
      const wrapped = `**${inner}**`;
      return {
        content: content.slice(0, start) + wrapped + content.slice(end),
        selectionStart: start + 2,
        selectionEnd: start + 2 + inner.length,
      };
    }
    case 'italic': {
      const inner = selected || 'italic text';
      const wrapped = `*${inner}*`;
      return {
        content: content.slice(0, start) + wrapped + content.slice(end),
        selectionStart: start + 1,
        selectionEnd: start + 1 + inner.length,
      };
    }
    case 'underline': {
      const inner = selected || 'underlined text';
      const wrapped = `__${inner}__`;
      return {
        content: content.slice(0, start) + wrapped + content.slice(end),
        selectionStart: start + 2,
        selectionEnd: start + 2 + inner.length,
      };
    }
    case 'strike': {
      const inner = selected || 'strikethrough text';
      const wrapped = `~~${inner}~~`;
      return {
        content: content.slice(0, start) + wrapped + content.slice(end),
        selectionStart: start + 2,
        selectionEnd: start + 2 + inner.length,
      };
    }
    case 'code': {
      const inner = selected || 'reference';
      const wrapped = `\`${inner}\``;
      return {
        content: content.slice(0, start) + wrapped + content.slice(end),
        selectionStart: start + 1,
        selectionEnd: start + 1 + inner.length,
      };
    }
  }
}
