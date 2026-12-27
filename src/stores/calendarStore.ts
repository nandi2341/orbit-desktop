import { create } from 'zustand';
import { getServices, isRepositoryError } from '../services/index.ts';
import type {
  CalendarEvent,
  CalendarEventCategory,
  CreateCalendarEventInput,
  EntityId,
  IsoTimestamp,
  RecurrenceRule,
  UpdateCalendarEventInput,
} from '../types/index.ts';

export type CalendarViewMode = 'month' | 'week' | 'day' | 'agenda';

export interface CalendarSeedEvent {
  title: string;
  description?: string;
  /** Offset in days from referenceNowMs (0 = today, -1 = yesterday, +2 = +2 days). */
  dayOffset: number;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  allDay?: boolean;
  location?: string | null;
  label?: string | null;
  category: CalendarEventCategory;
  recurrence?: RecurrenceRule | null;
}

export interface CalendarSeedData {
  events: readonly CalendarSeedEvent[];
}

interface CalendarState {
  events: CalendarEvent[];
  viewMode: CalendarViewMode;
  selectedDateKey: string;
  cursorDateKey: string;
  selectedCategory: CalendarEventCategory | 'all';
  showTaskDeadlines: boolean;
  showCompletedTasks: boolean;
  searchQuery: string;
  loading: boolean;
  initialized: boolean;
  error: string | null;

  load: (seed?: CalendarSeedData, referenceNowMs?: number) => Promise<void>;
  setViewMode: (mode: CalendarViewMode) => void;
  setSelectedDateKey: (dateKey: string) => void;
  setCursorDateKey: (dateKey: string) => void;
  goToToday: (referenceNowMs?: number) => void;
  stepPeriod: (delta: number) => void;
  setSelectedCategory: (category: CalendarEventCategory | 'all') => void;
  toggleCategoryFilter: (category: CalendarEventCategory) => void;
  toggleShowTaskDeadlines: () => void;
  setShowTaskDeadlines: (show: boolean) => void;
  setShowCompletedTasks: (show: boolean) => void;
  setSearchQuery: (query: string) => void;
  clearFilters: () => void;
  clearError: () => void;

  createEvent: (input: CreateCalendarEventInput) => Promise<CalendarEvent | null>;
  updateEvent: (id: EntityId, input: UpdateCalendarEventInput) => Promise<CalendarEvent | null>;
  deleteEvent: (id: EntityId) => Promise<boolean>;
}

function formatErrorMessage(err: unknown, fallback: string): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return fallback;
}

function toLocalDateKey(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseDateKey(dateKey: string): Date {
  const match = dateKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function buildLocalTimestamp(
  referenceNowMs: number,
  dayOffset: number,
  hour: number,
  minute: number,
): IsoTimestamp {
  const date = new Date(referenceNowMs);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

function sortEvents(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const startDiff = Date.parse(a.startAt) - Date.parse(b.startAt);
    if (startDiff !== 0) return startDiff;
    return a.id.localeCompare(b.id);
  });
}

function getInitialDateKey(): string {
  return toLocalDateKey(new Date());
}

/**
 * Shared Calendar event domain store.
 * Single source of truth for CalendarEvent records only — Tasks deadlines are
 * always derived read-only from `useTasksStore` and never duplicated here.
 */
export const useCalendarStore = create<CalendarState>((set, get) => ({
  events: [],
  viewMode: 'month',
  selectedDateKey: getInitialDateKey(),
  cursorDateKey: getInitialDateKey(),
  selectedCategory: 'all',
  showTaskDeadlines: true,
  showCompletedTasks: true,
  searchQuery: '',
  loading: false,
  initialized: false,
  error: null,

  load: async (seed, referenceNowMs) => {
    const { initialized, loading } = get();
    if (initialized || loading) return;

    set({ loading: true, error: null });
    try {
      const services = getServices();
      const repo = services.calendar;
      const allowSeed = services.persistenceMode !== 'sqlite';
      let events = await repo.list();

      if (allowSeed && events.length === 0 && seed) {
        const nowMs = referenceNowMs ?? Date.now();
        for (const item of seed.events) {
          const startAt = item.allDay
            ? buildLocalTimestamp(nowMs, item.dayOffset, 0, 0)
            : buildLocalTimestamp(nowMs, item.dayOffset, item.startHour, item.startMinute);
          const endAt = item.allDay
            ? buildLocalTimestamp(nowMs, item.dayOffset, 23, 59)
            : buildLocalTimestamp(nowMs, item.dayOffset, item.endHour, item.endMinute);

          await repo.create({
            title: item.title,
            description: item.description ?? '',
            startAt,
            endAt,
            allDay: Boolean(item.allDay),
            location: item.location ?? null,
            label: item.label ?? null,
            category: item.category,
            recurrence: item.recurrence ?? null,
          });
        }
        events = await repo.list();
      }

      const todayKey = toLocalDateKey(new Date(referenceNowMs ?? Date.now()));
      set({
        events: sortEvents(events),
        selectedDateKey: todayKey,
        cursorDateKey: todayKey,
        loading: false,
        initialized: true,
      });
    } catch (err) {
      set({
        loading: false,
        initialized: true,
        error: formatErrorMessage(err, 'Failed to load calendar events.'),
      });
    }
  },

  setViewMode: (mode) => set({ viewMode: mode }),

  setSelectedDateKey: (dateKey) => set({ selectedDateKey: dateKey }),

  setCursorDateKey: (dateKey) => set({ cursorDateKey: dateKey }),

  goToToday: (referenceNowMs) => {
    const todayKey = toLocalDateKey(new Date(referenceNowMs ?? Date.now()));
    set({ selectedDateKey: todayKey, cursorDateKey: todayKey });
  },

  stepPeriod: (delta) => {
    const { viewMode, cursorDateKey } = get();
    const cursor = parseDateKey(cursorDateKey);

    if (viewMode === 'month') {
      const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
      set({ cursorDateKey: toLocalDateKey(next) });
      return;
    }

    if (viewMode === 'week') {
      const next = new Date(cursor);
      next.setDate(cursor.getDate() + delta * 7);
      set({ cursorDateKey: toLocalDateKey(next) });
      return;
    }

    if (viewMode === 'day') {
      const next = new Date(cursor);
      next.setDate(cursor.getDate() + delta);
      const nextKey = toLocalDateKey(next);
      set({ cursorDateKey: nextKey, selectedDateKey: nextKey });
      return;
    }

    // Agenda steps by month window
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    set({ cursorDateKey: toLocalDateKey(next) });
  },

  setSelectedCategory: (category) => set({ selectedCategory: category }),

  toggleCategoryFilter: (category) =>
    set((state) => ({
      selectedCategory: state.selectedCategory === category ? 'all' : category,
    })),

  toggleShowTaskDeadlines: () =>
    set((state) => ({ showTaskDeadlines: !state.showTaskDeadlines })),

  setShowTaskDeadlines: (show) => set({ showTaskDeadlines: show }),

  setShowCompletedTasks: (show) => set({ showCompletedTasks: show }),

  setSearchQuery: (query) => set({ searchQuery: query }),

  clearFilters: () =>
    set({
      selectedCategory: 'all',
      showTaskDeadlines: true,
      showCompletedTasks: true,
      searchQuery: '',
    }),

  clearError: () => set({ error: null }),

  createEvent: async (input) => {
    set({ error: null });
    try {
      const created = await getServices().calendar.create(input);
      set((state) => ({
        events: sortEvents([...state.events, created]),
      }));
      return created;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to create event.') });
      return null;
    }
  },

  updateEvent: async (id, input) => {
    set({ error: null });
    try {
      const updated = await getServices().calendar.update(id, input);
      set((state) => ({
        events: sortEvents(state.events.map((event) => (event.id === id ? updated : event))),
      }));
      return updated;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to update event.') });
      return null;
    }
  },

  deleteEvent: async (id) => {
    set({ error: null });
    try {
      await getServices().calendar.delete(id);
      set((state) => ({
        events: state.events.filter((event) => event.id !== id),
      }));
      return true;
    } catch (err) {
      set({ error: formatErrorMessage(err, 'Failed to delete event.') });
      return false;
    }
  },
}));
