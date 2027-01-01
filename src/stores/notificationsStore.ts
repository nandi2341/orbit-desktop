import { create } from 'zustand';
import type { CalendarEvent, OrbitRouteId } from '../types/index.ts';
import type { NotificationsPreferencesConfig } from '../types/desktopCustomization.ts';
import type { HabitsOverview } from '../types/habits.ts';

const READ_IDS_STORAGE_KEY = 'orbit.notifications.readIds';
const MAX_READ_IDS = 200;

export type OrbitNotificationSource = 'calendar' | 'habits' | 'focus';

export interface OrbitNotificationItem {
  id: string;
  source: OrbitNotificationSource;
  title: string;
  detail: string;
  timestampIso: string;
  route: OrbitRouteId;
  read: boolean;
}

function loadReadIds(): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) {
    return new Set();
  }
  try {
    const raw = window.localStorage.getItem(READ_IDS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function persistReadIds(ids: Set<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const arr = Array.from(ids).slice(-MAX_READ_IDS);
    window.localStorage.setItem(READ_IDS_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors in restricted WebView environments.
  }
}

export interface NotificationSyncInput {
  events: readonly CalendarEvent[];
  habitsOverview: HabitsOverview | null;
  lastFocusMessage: string | null;
  preferences: NotificationsPreferencesConfig;
  nowMs?: number;
}

export function buildLiveNotifications(
  input: NotificationSyncInput,
  readIds: ReadonlySet<string>,
): OrbitNotificationItem[] {
  const nowMs = input.nowMs ?? Date.now();
  const items: OrbitNotificationItem[] = [];

  if (input.preferences.upcomingEvents) {
    const windowEndMs = nowMs + 24 * 60 * 60 * 1000;
    const upcoming = input.events
      .filter((evt) => {
        const startMs = new Date(evt.startAt).getTime();
        const endMs = new Date(evt.endAt).getTime();
        return Number.isFinite(startMs) && endMs >= nowMs && startMs <= windowEndMs;
      })
      .sort(
        (a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime(),
      )
      .slice(0, 5);

    for (const evt of upcoming) {
      const id = `cal:${evt.id}:${evt.startAt}`;
      const start = new Date(evt.startAt);
      const timeText = evt.allDay
        ? 'All day'
        : start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      items.push({
        id,
        source: 'calendar',
        title: evt.title,
        detail: `Upcoming event at ${timeText}`,
        timestampIso: evt.startAt,
        route: 'calendar',
        read: readIds.has(id),
      });
    }
  }

  if (input.preferences.dailyHabits && input.habitsOverview) {
    const { summary } = input.habitsOverview;
    if (summary.todayTotal > 0) {
      const id = `habits:${summary.todayDate}:${summary.todayCompleted}/${summary.todayTotal}`;
      const allDone = summary.todayRemaining === 0;
      items.push({
        id,
        source: 'habits',
        title: allDone ? 'Daily habits complete' : 'Daily habits reminder',
        detail: allDone
          ? `${summary.todayCompleted} of ${summary.todayTotal} habits completed today.`
          : `${summary.todayRemaining} habit${summary.todayRemaining === 1 ? '' : 's'} remaining today (${summary.todayCompleted}/${summary.todayTotal} done).`,
        timestampIso: `${summary.todayDate}T08:00:00.000Z`,
        route: 'habits',
        read: readIds.has(id),
      });
    }
  }

  if (input.lastFocusMessage && input.lastFocusMessage.trim().length > 0) {
    const id = `focus:${input.lastFocusMessage}`;
    items.push({
      id,
      source: 'focus',
      title: 'Focus session completed',
      detail: input.lastFocusMessage,
      timestampIso: new Date(nowMs).toISOString(),
      route: 'focus',
      read: readIds.has(id),
    });
  }

  return items;
}

export interface NotificationsStoreState {
  items: OrbitNotificationItem[];
  readIds: string[];
  unreadCount: number;
  lastSyncedAtMs: number;
  syncFromSources: (input: NotificationSyncInput) => void;
  markAsRead: (id: string) => void;
  markAllAsRead: () => void;
  resetStore: () => void;
}

export const useNotificationsStore = create<NotificationsStoreState>((set, get) => ({
  items: [],
  readIds: Array.from(loadReadIds()),
  unreadCount: 0,
  lastSyncedAtMs: 0,

  syncFromSources: (input) => {
    const readSet = new Set(get().readIds);
    const items = buildLiveNotifications(input, readSet);
    const unreadCount = items.reduce((acc, item) => acc + (item.read ? 0 : 1), 0);
    set({
      items,
      unreadCount,
      lastSyncedAtMs: input.nowMs ?? Date.now(),
    });
  },

  markAsRead: (id) => {
    const readSet = new Set(get().readIds);
    if (readSet.has(id)) return;
    readSet.add(id);
    persistReadIds(readSet);
    const nextItems = get().items.map((item) =>
      item.id === id ? { ...item, read: true } : item,
    );
    const unreadCount = nextItems.reduce((acc, item) => acc + (item.read ? 0 : 1), 0);
    set({
      readIds: Array.from(readSet),
      items: nextItems,
      unreadCount,
    });
  },

  markAllAsRead: () => {
    const readSet = new Set(get().readIds);
    const nextItems = get().items.map((item) => {
      readSet.add(item.id);
      return { ...item, read: true };
    });
    persistReadIds(readSet);
    set({
      readIds: Array.from(readSet),
      items: nextItems,
      unreadCount: 0,
    });
  },

  resetStore: () => {
    persistReadIds(new Set());
    set({
      items: [],
      readIds: [],
      unreadCount: 0,
      lastSyncedAtMs: 0,
    });
  },
}));
