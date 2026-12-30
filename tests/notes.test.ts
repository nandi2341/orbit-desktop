import { afterEach, describe, expect, it, vi } from 'vitest';
import { createNoteAutosaveController } from '../src/features/notes/noteAutosave.ts';
import {
  applyTextFormat,
  computeLibraryCounts,
  extractNoteExcerpt,
  filterAndSortNotes,
  formatRelativeNoteTime,
  parseInlineSegments,
  parseMarkdownBlocks,
  toggleChecklistLine,
} from '../src/features/notes/notesHelpers.ts';
import { NOTES_PREVIEW_SEED } from '../src/features/notes/notesPreviewData.ts';
import {
  createInMemoryNotesRepository,
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import { useNotesStore } from '../src/stores/notesStore.ts';
import type { Note } from '../src/types/index.ts';

function resetNotesState() {
  resetServices();
  useNotesStore.setState({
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
  });
}

describe('notes helpers', () => {
  const fixedNowMs = Date.parse('2026-12-27T12:00:00.000Z');

  it('formats relative timestamps consistently', () => {
    expect(formatRelativeNoteTime('2026-12-27T11:59:40.000Z', fixedNowMs)).toBe('Just now');
    expect(formatRelativeNoteTime('2026-12-27T11:48:00.000Z', fixedNowMs)).toBe('12 min ago');
    expect(formatRelativeNoteTime('2026-12-27T09:00:00.000Z', fixedNowMs)).toBe('3h ago');
    expect(formatRelativeNoteTime('2026-12-26T10:00:00.000Z', fixedNowMs)).toBe('Yesterday');
    expect(formatRelativeNoteTime('2026-12-24T10:00:00.000Z', fixedNowMs)).toBe('Dec 24');
    expect(formatRelativeNoteTime('invalid', fixedNowMs)).toBe('Unknown');
  });

  it('strips markdown markers for clean note list excerpts', () => {
    const content = '## Heading\n\n- [x] Done **task**\n> A `quote` line';
    expect(extractNoteExcerpt(content)).toBe('Heading Done task A quote line');
    expect(extractNoteExcerpt('   \n  ')).toBe('Empty note — start writing your ideas.');
    expect(extractNoteExcerpt('a'.repeat(120), 40)).toHaveLength(40);
  });

  it('parses markdown blocks and toggles checklist items cleanly', () => {
    const source = [
      'Intro with **bold** and `code`',
      '## Next steps',
      '- [x] Completed',
      '- [ ] Pending',
      '- Bullet one',
      '1. First',
      '> Quiet workspace',
    ].join('\n');

    const blocks = parseMarkdownBlocks(source);
    expect(blocks.map((block) => block.type)).toEqual([
      'paragraph',
      'heading',
      'checklist',
      'bullet-list',
      'ordered-list',
      'quote',
    ]);

    const toggled = toggleChecklistLine(source, 3);
    expect(toggled.split('\n')[3]).toBe('- [x] Pending');
    const untoggled = toggleChecklistLine(toggled, 2);
    expect(untoggled.split('\n')[2]).toBe('- [ ] Completed');

    const segments = parseInlineSegments('Hello **world** and `ref`');
    expect(segments.map((s) => s.type)).toEqual(['text', 'bold', 'text', 'code']);
  });

  it('applies toolbar formatting actions without losing surrounding content', () => {
    const bold = applyTextFormat('Hello world', 6, 11, 'bold');
    expect(bold.content).toBe('Hello **world**');

    const heading = applyTextFormat('Line one\nLine two', 10, 14, 'h2');
    expect(heading.content).toBe('Line one\n## Line two');

    const checklist = applyTextFormat('## Draft item', 0, 5, 'checklist');
    expect(checklist.content).toBe('- [ ] Draft item');
  });

  it('computes accurate live library counts and filters/sorts notes', () => {
    const sampleNotes: Note[] = [
      {
        id: 'n1',
        title: 'Alpha',
        content: 'Design system notes',
        folderId: 'f1',
        tagIds: ['t1'],
        pinned: true,
        favorite: true,
        archived: false,
        trashedAt: null,
        createdAt: '2026-12-20T12:00:00.000Z',
        updatedAt: '2026-12-27T11:30:00.000Z',
      },
      {
        id: 'n2',
        title: 'Beta',
        content: 'Meeting outline',
        folderId: 'f2',
        tagIds: ['t2'],
        pinned: false,
        favorite: false,
        archived: false,
        trashedAt: null,
        createdAt: '2026-12-10T12:00:00.000Z',
        updatedAt: '2026-12-15T12:00:00.000Z',
      },
      {
        id: 'n3',
        title: 'Old Archive',
        content: 'Stored away',
        folderId: 'f1',
        tagIds: ['t1'],
        pinned: false,
        favorite: true,
        archived: true,
        trashedAt: null,
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-02T12:00:00.000Z',
      },
      {
        id: 'n4',
        title: 'Deleted Clip',
        content: 'In trash',
        folderId: 'f1',
        tagIds: [],
        pinned: false,
        favorite: false,
        archived: false,
        trashedAt: '2026-12-26T12:00:00.000Z',
        createdAt: '2026-12-01T12:00:00.000Z',
        updatedAt: '2026-12-26T12:00:00.000Z',
      },
    ];

    const counts = computeLibraryCounts(sampleNotes, fixedNowMs);
    expect(counts).toEqual({
      all: 2,
      favorites: 2,
      recent: 1,
      archived: 1,
      trash: 1,
      byFolder: { f1: 1, f2: 1 },
      byTag: { t1: 1, t2: 1 },
    });

    const folders = [
      { id: 'f1', name: 'Projects', parentId: null, sortOrder: 0, createdAt: '', updatedAt: '' },
      { id: 'f2', name: 'Work', parentId: null, sortOrder: 1, createdAt: '', updatedAt: '' },
    ];
    const tags = [
      { id: 't1', name: 'Design' },
      { id: 't2', name: 'Meetings' },
    ];

    const bySearch = filterAndSortNotes(sampleNotes, {
      libraryView: 'all',
      selectedFolderId: null,
      selectedTagId: null,
      searchQuery: 'projects',
      pinnedOnly: false,
      sortBy: 'updated',
      folders,
      tags,
      nowMs: fixedNowMs,
    });
    expect(bySearch.map((n) => n.id)).toEqual(['n1']);

    const trashItems = filterAndSortNotes(sampleNotes, {
      libraryView: 'trash',
      selectedFolderId: null,
      selectedTagId: null,
      searchQuery: '',
      pinnedOnly: false,
      sortBy: 'updated',
      folders,
      tags,
      nowMs: fixedNowMs,
    });
    expect(trashItems.map((n) => n.id)).toEqual(['n4']);
  });
});

describe('notes repository extensions and store lifecycle', () => {
  afterEach(() => {
    resetNotesState();
  });

  it('supports folders, tags, favorites, archive, and trash filters in NotesRepository', async () => {
    const repo = createInMemoryNotesRepository();
    const folder = await repo.createFolder({ name: 'Projects', color: 'accent' });
    const tag = await repo.createTag({ name: 'Design', color: 'secondary' });
    const duplicateTag = await repo.createTag({ name: 'design' });
    expect(duplicateTag.id).toBe(tag.id);

    await expect(repo.createFolder({ name: 'projects' })).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    const note = await repo.create({
      title: 'Specs',
      folderId: folder.id,
      tagIds: [tag.id],
      favorite: true,
    });

    expect((await repo.list({ favorite: true })).map((n) => n.id)).toEqual([note.id]);
    expect((await repo.list({ trashed: false })).map((n) => n.id)).toEqual([note.id]);

    await repo.update(note.id, { archived: true });
    expect((await repo.list({ archived: true })).map((n) => n.id)).toEqual([note.id]);

    await repo.update(note.id, { trashedAt: '2026-12-27T10:00:00.000Z' });
    expect((await repo.list({ trashed: true })).map((n) => n.id)).toEqual([note.id]);
    expect(await repo.list({ trashed: false })).toHaveLength(0);
  });

  it('seeds preview data once through ServiceRegistry and supports full note workflows', async () => {
    setServices(createInMemoryServiceRegistry());
    const fixedNow = Date.parse('2026-12-27T12:00:00.000Z');

    await useNotesStore.getState().load(NOTES_PREVIEW_SEED, fixedNow);
    const initial = useNotesStore.getState();
    expect(initial.folders).toHaveLength(4);
    expect(initial.tags).toHaveLength(4);
    expect(initial.notes).toHaveLength(9);

    const counts = computeLibraryCounts(initial.notes, fixedNow);
    expect(counts.all).toBe(7);
    expect(counts.favorites).toBe(2);
    expect(counts.recent).toBe(6);
    expect(counts.archived).toBe(1);
    expect(counts.trash).toBe(1);

    // Create new note
    const created = await useNotesStore.getState().createNote({
      title: 'Fresh Draft',
      content: 'Testing local preview store',
    });
    expect(created).not.toBeNull();
    expect(useNotesStore.getState().selectedNoteId).toBe(created!.id);

    // Edit note
    await useNotesStore.getState().updateNote(created!.id, {
      title: 'Renamed Draft',
      content: 'Updated body',
    });
    expect(
      useNotesStore.getState().notes.find((n) => n.id === created!.id)?.title,
    ).toBe('Renamed Draft');

    // Favorite, move to trash, restore, then permanently delete
    await useNotesStore.getState().toggleFavorite(created!.id);
    expect(
      useNotesStore.getState().notes.find((n) => n.id === created!.id)?.favorite,
    ).toBe(true);

    await useNotesStore.getState().moveToTrash(created!.id);
    expect(
      useNotesStore.getState().notes.find((n) => n.id === created!.id)?.trashedAt,
    ).not.toBeNull();

    await useNotesStore.getState().restoreNote(created!.id);
    expect(
      useNotesStore.getState().notes.find((n) => n.id === created!.id)?.trashedAt,
    ).toBeNull();

    const deleted = await useNotesStore.getState().deleteNotePermanently(created!.id);
    expect(deleted).toBe(true);
    expect(useNotesStore.getState().notes.some((n) => n.id === created!.id)).toBe(false);
  });
});

describe('FE-C2 note autosave controller', () => {
  afterEach(() => {
    vi.useRealTimers();
    resetNotesState();
  });

  it('flushes pending draft to the original noteId on switch/unmount without losing edits', async () => {
    vi.useFakeTimers();
    const saved: Array<{ id: string; title?: string; content?: string }> = [];
    const autosave = createNoteAutosaveController({
      delayMs: 260,
      onSave: (id, input) => {
        saved.push({ id, title: input.title, content: input.content });
      },
    });

    autosave.schedule('note-a', 'Draft A', 'Unsaved body A');
    expect(autosave.hasPending('note-a')).toBe(true);

    // Simulates switching note or unmounting before the 260ms debounce elapses.
    autosave.flush();
    await vi.runAllTicks();
    expect(saved).toEqual([{ id: 'note-a', title: 'Draft A', content: 'Unsaved body A' }]);
    expect(autosave.hasPending()).toBe(false);

    // Simulates scheduling edits on note-b immediately after note-a had a pending draft.
    autosave.schedule('note-a', '   ', 'Blank title note A');
    autosave.schedule('note-b', 'Draft B', 'Body B');
    await vi.runAllTicks();
    expect(saved).toEqual([
      { id: 'note-a', title: 'Draft A', content: 'Unsaved body A' },
      { id: 'note-a', title: 'Untitled note', content: 'Blank title note A' },
    ]);

    await vi.advanceTimersByTimeAsync(260);
    expect(saved).toHaveLength(3);
    expect(saved[2]).toEqual({ id: 'note-b', title: 'Draft B', content: 'Body B' });
  });

  it('serializes per-note saves so an older request cannot overwrite newer edits', async () => {
    const order: Array<{ id: string; content?: string }> = [];
    let resolveFirst!: () => void;
    let callCount = 0;

    const autosave = createNoteAutosaveController({
      delayMs: 260,
      onSave: (id, input) => {
        callCount += 1;
        order.push({ id, content: input.content });
        if (callCount === 1) {
          return new Promise((resolve) => {
            resolveFirst = () => resolve(null);
          });
        }
        return Promise.resolve(null);
      },
    });

    autosave.schedule('note-a', 'Title', 'v1');
    autosave.flush();
    await Promise.resolve();
    expect(order).toEqual([{ id: 'note-a', content: 'v1' }]);

    // While v1 is still in flight, v2 and v3 are flushed; only latest (v3) should follow v1.
    autosave.schedule('note-a', 'Title', 'v2');
    autosave.flush();
    autosave.schedule('note-a', 'Title', 'v3');
    autosave.flush();
    await Promise.resolve();
    expect(order).toEqual([{ id: 'note-a', content: 'v1' }]);

    resolveFirst();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await Promise.resolve();
    expect(order).toEqual([
      { id: 'note-a', content: 'v1' },
      { id: 'note-a', content: 'v3' },
    ]);
  });

  it('skips redundant flushDraft when unchanged and cancels only the targeted note on delete', async () => {
    vi.useFakeTimers();
    const saved: Array<{ id: string; content?: string }> = [];
    const autosave = createNoteAutosaveController({
      delayMs: 260,
      onSave: (id, input) => {
        saved.push({ id, content: input.content });
      },
    });

    autosave.flushDraft('note-a', 'Same', 'Body', 'Same', 'Body');
    await Promise.resolve();
    expect(saved).toHaveLength(0);

    autosave.schedule('note-a', 'Same', 'Deleted draft');
    autosave.cancel('note-a');
    vi.advanceTimersByTime(300);
    await Promise.resolve();
    expect(saved).toHaveLength(0);

    // flushDraft for note-b must flush an unrelated pending draft for note-a first.
    autosave.schedule('note-a', 'A', 'Pending A');
    autosave.flushDraft('note-b', 'B', 'Same B', 'B', 'Same B');
    await Promise.resolve();
    expect(saved).toEqual([{ id: 'note-a', content: 'Pending A' }]);
  });
});
