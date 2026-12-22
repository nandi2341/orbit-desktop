import { afterEach, describe, expect, it } from 'vitest';
import {
  createInMemoryNotesRepository,
  createInMemoryServiceRegistry,
  createInMemoryTasksRepository,
  getServices,
  isRepositoryError,
  projectTaskDeadlines,
  resetServices,
  setServices,
} from '../src/services/index.ts';
import type { ThemeDefinition } from '../src/types/index.ts';

function createClockSequence(timestamps: readonly string[]) {
  let index = 0;
  return () => {
    const value = timestamps[Math.min(index, timestamps.length - 1)];
    index += 1;
    return value;
  };
}

describe('in-memory repositories and service registry', () => {
  afterEach(() => {
    resetServices();
  });

  it('supports NotesRepository CRUD, filtering, defensive cloning, and errors', async () => {
    const notes = createInMemoryNotesRepository({
      now: createClockSequence([
        '2026-12-22T01:00:00.000Z',
        '2026-12-22T02:00:00.000Z',
        '2026-12-22T03:00:00.000Z',
      ]),
    });

    const created = await notes.create({
      title: '  Sprint Notes  ',
      content: 'Outline tasks for Phase 2',
      folderId: 'folder-1',
      tagIds: ['tag-a', 'tag-a', 'tag-b'],
    });
    expect(created.id).toBe('note-1');
    expect(created.title).toBe('Sprint Notes');
    expect(created.tagIds).toEqual(['tag-a', 'tag-b']);

    // Mutating returned object must not affect stored record.
    created.title = 'Mutated Locally';
    created.tagIds.push('tag-x');
    const fetched = await notes.getById('note-1');
    expect(fetched?.title).toBe('Sprint Notes');
    expect(fetched?.tagIds).toEqual(['tag-a', 'tag-b']);

    await notes.create({ title: 'Pinned Note', pinned: true, content: 'Top item' });
    const list = await notes.list();
    expect(list.map((item) => item.id)).toEqual(['note-2', 'note-1']);

    const bySearch = await notes.list({ search: 'phase 2' });
    expect(bySearch.map((item) => item.id)).toEqual(['note-1']);

    const byTag = await notes.list({ tagId: 'tag-b' });
    expect(byTag.map((item) => item.id)).toEqual(['note-1']);

    const updated = await notes.update('note-1', { pinned: true, folderId: null });
    expect(updated.pinned).toBe(true);
    expect(updated.folderId).toBeNull();
    expect(updated.updatedAt).toBe('2026-12-22T03:00:00.000Z');

    await notes.delete('note-1');
    expect(await notes.getById('note-1')).toBeNull();

    await expect(notes.update('missing', { title: 'x' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(notes.delete('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(notes.create({ title: '   ' })).rejects.toSatisfy(
      (err) => isRepositoryError(err) && err.code === 'VALIDATION_ERROR',
    );
  });

  it('supports TasksRepository CRUD, completedAt lifecycle, filtering, and validation', async () => {
    const tasks = createInMemoryTasksRepository({
      now: createClockSequence([
        '2026-12-22T01:00:00.000Z',
        '2026-12-22T02:00:00.000Z',
        '2026-12-22T03:00:00.000Z',
      ]),
    });

    const task = await tasks.create({
      title: 'Review design refs',
      priority: 'high',
      dueAt: '2026-12-24T09:00:00.000Z',
    });
    expect(task.status).toBe('todo');
    expect(task.completedAt).toBeNull();

    const completed = await tasks.update(task.id, { status: 'done' });
    expect(completed.completedAt).toBe('2026-12-22T02:00:00.000Z');

    const reopened = await tasks.update(task.id, { status: 'in_progress' });
    expect(reopened.completedAt).toBeNull();

    const withDue = await tasks.list({ hasDueDate: true, priority: 'high' });
    expect(withDue).toHaveLength(1);
    expect(await tasks.list({ status: 'done' })).toHaveLength(0);

    await expect(
      tasks.create({ title: 'Bad date', dueAt: 'not-a-timestamp' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', field: 'dueAt' });
    await expect(tasks.delete('missing-task')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('supports CalendarRepository CRUD, range overlap filtering, and recurrence validation', async () => {
    const { calendar } = createInMemoryServiceRegistry({
      now: createClockSequence(['2026-12-22T01:00:00.000Z', '2026-12-22T02:00:00.000Z']),
    });

    const event = await calendar.create({
      title: 'Planning Sync',
      startAt: '2026-12-25T10:00:00.000Z',
      endAt: '2026-12-25T11:00:00.000Z',
      recurrence: { frequency: 'weekly', interval: 1, until: null, count: 4 },
    });
    expect(event.id).toBe('event-1');

    await calendar.create({
      title: 'Earlier Event',
      startAt: '2026-12-23T08:00:00.000Z',
      endAt: '2026-12-23T09:00:00.000Z',
    });

    const ordered = await calendar.list();
    expect(ordered.map((item) => item.title)).toEqual(['Earlier Event', 'Planning Sync']);

    const inRange = await calendar.list({
      from: '2026-12-25T00:00:00.000Z',
      to: '2026-12-25T23:59:59.000Z',
    });
    expect(inRange.map((item) => item.id)).toEqual(['event-1']);

    await expect(
      calendar.create({
        title: 'Invalid range',
        startAt: '2026-12-25T12:00:00.000Z',
        endAt: '2026-12-25T11:00:00.000Z',
      }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', field: 'endAt' });

    await expect(
      calendar.update('event-1', { endAt: '2026-12-25T09:00:00.000Z' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR', field: 'endAt' });
  });

  it('projects task deadlines without duplicating tasks into CalendarRepository', async () => {
    const { tasks, calendar } = createInMemoryServiceRegistry();
    await tasks.create({ title: 'Later Task', dueAt: '2026-12-30T12:00:00.000Z' });
    await tasks.create({ title: 'No Due Date' });
    await tasks.create({ title: 'Sooner Task', dueAt: '2026-12-23T12:00:00.000Z' });

    const deadlines = projectTaskDeadlines(await tasks.list());
    expect(deadlines.map((d) => d.title)).toEqual(['Sooner Task', 'Later Task']);
    expect(await calendar.list()).toHaveLength(0);
  });

  it('supports SettingsRepository and ThemesRepository including built-in protection', async () => {
    const builtInTheme: ThemeDefinition = {
      id: 'orbit-dark',
      name: 'ORBIT Dark',
      mode: 'dark',
      builtIn: true,
      tokens: {},
    };

    const registry = createInMemoryServiceRegistry({ initialThemes: [builtInTheme] });
    const defaults = await registry.settings.get();
    expect(defaults.themeMode).toBe('dark');
    expect(defaults.activeThemeId).toBe('orbit-dark');

    const updated = await registry.settings.update({ themeMode: 'light', sidebarCollapsed: true });
    expect(updated.themeMode).toBe('light');
    expect(updated.sidebarCollapsed).toBe(true);

    await expect(registry.settings.update({ activeThemeId: '  ' })).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
    });

    const saved = await registry.themes.save({
      id: 'custom-1',
      name: 'Custom Fixture',
      mode: 'dark',
      builtIn: false,
      tokens: { '--color-accent': '#88AAFF' },
    });
    expect(saved.id).toBe('custom-1');

    await expect(
      registry.themes.save({ ...builtInTheme, name: 'Overwrite Attempt' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(registry.themes.delete('orbit-dark')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(registry.themes.delete('missing-theme')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    await registry.themes.delete('custom-1');
    expect(await registry.themes.getById('custom-1')).toBeNull();
  });

  it('swaps injected service registries cleanly via setServices and resetServices', async () => {
    const customRegistry = createInMemoryServiceRegistry();
    setServices(customRegistry);
    await getServices().notes.create({ title: 'Injected Note' });

    expect(await customRegistry.notes.list()).toHaveLength(1);
    resetServices();
    expect(await getServices().notes.list()).toHaveLength(0);
  });
});
