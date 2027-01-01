import type { OrbitModuleMeta, OrbitRouteId } from '../types/app.ts';

export const DEFAULT_ROUTE: OrbitRouteId = 'dashboard';

/**
 * Canonical client-side route registry inside ORBIT's single main window.
 * Keeps route metadata typed and centralized without inventing module business UI.
 */
export const ORBIT_ROUTES: readonly OrbitModuleMeta[] = [
  {
    id: 'dashboard',
    name: 'Dashboard',
    path: '#/dashboard',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 2',
    description:
      'Unified workspace overview for live task summaries, upcoming events, and shared focus/playback status.',
    referenceNote: 'design/reference/01-dashboard/dashboard.jpg',
  },
  {
    id: 'orbit-bar',
    name: 'Orbit Bar',
    path: '#/orbit-bar',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 2',
    description:
      'In-app quick command and capture surface sharing live state inside the single main window.',
    referenceNote:
      'design/reference/02-orbit-bar/orbit-bar-compact.jpg, design/reference/02-orbit-bar/orbit-bar-expanded.jpg',
  },
  {
    id: 'notes',
    name: 'Notes',
    path: '#/notes',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 3',
    description: 'Local-first notes workspace connected to quick-capture actions and shared state.',
    referenceNote: 'design/reference/03-notes/notes.jpg',
  },
  {
    id: 'tasks',
    name: 'Tasks',
    path: '#/tasks',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 3',
    description:
      'Single source of truth for tasks, status toggles, and deadlines referenced by Dashboard and Calendar.',
    referenceNote: 'design/reference/04-tasks/tasks.jpg',
  },
  {
    id: 'calendar',
    name: 'Calendar',
    path: '#/calendar',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 4',
    description:
      'Schedule workspace displaying calendar events alongside live task deadlines without duplicating task records.',
    referenceNote:
      'design/reference/05-calendar/calendar_1.jpg, design/reference/05-calendar/calendar_2.jpg',
  },
  {
    id: 'music',
    name: 'Music',
    path: '#/music',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 6',
    description: 'Local-first music workspace synchronized with persistent playback controls.',
    referenceNote: 'design/reference/06-music/',
  },
  {
    id: 'focus',
    name: 'Focus',
    path: '#/focus',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 8',
    description: 'Focus session workspace and timers reflected across Dashboard and Orbit Bar.',
    referenceNote:
      'design/reference/07-focus-habits/fokus.jpg, design/reference/07-focus-habits/fokus-paused.jpg',
  },
  {
    id: 'system',
    name: 'System Monitor',
    path: '#/system',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 11',
    description: 'Lightweight native hardware monitoring via Rust sysinfo with live/sample modes and background auto-pause.',
    referenceNote: 'design/reference/10-system-workspace/',
  },
  {
    id: 'habits',
    name: 'Habit Tracker',
    path: '#/habits',
    status: 'prototype',
    group: 'core',
    phase: 'Phase 8',
    description: 'Habit definitions, logs, and progress tracking persisted locally in SQLite.',
    referenceNote: 'design/reference/07-focus-habits/habits.jpg',
  },
  {
    id: 'widgets',
    name: 'Widget Center',
    path: '#/widgets',
    status: 'prototype',
    group: 'planned',
    phase: 'Phase 13',
    description:
      'Manage 9 live desktop widgets, stacking order, appearance, behavior, and layout profiles.',
    referenceNote: 'design/reference/11-widget-center/',
  },
  {
    id: 'settings',
    name: 'Settings',
    path: '#/settings',
    status: 'prototype',
    group: 'system',
    phase: 'Phase 9',
    description:
      'Application appearance preferences and Theme Studio with presets, accent swatches, live preview, WCAG contrast checks, and custom themes.',
    referenceNote: 'design/reference/08-theme-studio/',
  },
];

const ROUTE_MAP = new Map<OrbitRouteId, OrbitModuleMeta>(
  ORBIT_ROUTES.map((route) => [route.id, route]),
);

export function getRouteMeta(id: OrbitRouteId): OrbitModuleMeta {
  return ROUTE_MAP.get(id) ?? ORBIT_ROUTES[0];
}

export function isValidRouteId(value: string): value is OrbitRouteId {
  return ROUTE_MAP.has(value as OrbitRouteId);
}

/**
 * Parses a URL hash (e.g. `#/notes`, `#notes`, empty) into a valid OrbitRouteId.
 * Falls back safely to DEFAULT_ROUTE for unknown hashes.
 */
export function parseRouteFromHash(hash: string): OrbitRouteId {
  const normalized = hash.replace(/^#\/?/, '').split(/[?#]/)[0]?.trim().toLowerCase() ?? '';
  return isValidRouteId(normalized) ? normalized : DEFAULT_ROUTE;
}

export function toRouteHash(id: OrbitRouteId): string {
  return `#/${id}`;
}
