import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROUTE,
  getRouteMeta,
  isValidRouteId,
  ORBIT_ROUTES,
  parseRouteFromHash,
  toRouteHash,
} from '../src/app/routes.ts';

describe('route registry and hash helpers', () => {
  it('defines unique route IDs and paths', () => {
    const ids = new Set(ORBIT_ROUTES.map((route) => route.id));
    const paths = new Set(ORBIT_ROUTES.map((route) => route.path));
    expect(ids.size).toBe(ORBIT_ROUTES.length);
    expect(paths.size).toBe(ORBIT_ROUTES.length);
  });

  it('validates known and unknown route IDs', () => {
    expect(isValidRouteId('dashboard')).toBe(true);
    expect(isValidRouteId('orbit-bar')).toBe(true);
    expect(isValidRouteId('settings')).toBe(true);
    expect(isValidRouteId('unknown-module')).toBe(false);
    expect(isValidRouteId('')).toBe(false);
  });

  it('formats route hashes consistently', () => {
    expect(toRouteHash('dashboard')).toBe('#/dashboard');
    expect(toRouteHash('orbit-bar')).toBe('#/orbit-bar');
    expect(toRouteHash('notes')).toBe('#/notes');
  });

  it('parses valid hash variants and strips query fragments', () => {
    expect(parseRouteFromHash('#/tasks')).toBe('tasks');
    expect(parseRouteFromHash('#calendar')).toBe('calendar');
    expect(parseRouteFromHash('#/NOTES?view=list')).toBe('notes');
    expect(parseRouteFromHash('#/orbit-bar#section')).toBe('orbit-bar');
  });

  it('falls back to DEFAULT_ROUTE for empty or invalid hashes', () => {
    expect(parseRouteFromHash('')).toBe(DEFAULT_ROUTE);
    expect(parseRouteFromHash('#')).toBe(DEFAULT_ROUTE);
    expect(parseRouteFromHash('#/does-not-exist')).toBe(DEFAULT_ROUTE);
  });

  it('returns matching metadata via getRouteMeta', () => {
    const notesMeta = getRouteMeta('notes');
    expect(notesMeta.name).toBe('Notes');
    expect(notesMeta.path).toBe('#/notes');
    expect(notesMeta.status).toBe('prototype');
  });
});
