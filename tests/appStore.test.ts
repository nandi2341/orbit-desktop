import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '../src/stores/appStore.ts';

describe('app store', () => {
  const mockLocation = { hash: '#/dashboard' };

  beforeEach(() => {
    mockLocation.hash = '#/dashboard';
    vi.stubGlobal('window', { location: mockLocation });
    useAppStore.setState({
      activeRoute: 'dashboard',
      sidebarCollapsed: false,
      orbitBarExpanded: false,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('navigates between routes and updates window.location.hash', () => {
    useAppStore.getState().navigate('tasks');
    expect(useAppStore.getState().activeRoute).toBe('tasks');
    expect(mockLocation.hash).toBe('#/tasks');
  });

  it('syncs route from hash without mutating location or duplicating identical state', () => {
    const initialRef = useAppStore.getState();
    useAppStore.getState().setRouteFromHash('dashboard');
    expect(useAppStore.getState()).toBe(initialRef);

    useAppStore.getState().setRouteFromHash('calendar');
    expect(useAppStore.getState().activeRoute).toBe('calendar');
    expect(mockLocation.hash).toBe('#/dashboard');
  });

  it('toggles and explicitly sets sidebarCollapsed', () => {
    useAppStore.getState().toggleSidebar();
    expect(useAppStore.getState().sidebarCollapsed).toBe(true);

    useAppStore.getState().toggleSidebar();
    expect(useAppStore.getState().sidebarCollapsed).toBe(false);

    useAppStore.getState().setSidebarCollapsed(true);
    expect(useAppStore.getState().sidebarCollapsed).toBe(true);
  });

  it('toggles, sets, and collapses orbitBarExpanded on route navigation', () => {
    useAppStore.getState().toggleOrbitBar();
    expect(useAppStore.getState().orbitBarExpanded).toBe(true);

    useAppStore.getState().navigate('notes');
    expect(useAppStore.getState().activeRoute).toBe('notes');
    expect(useAppStore.getState().orbitBarExpanded).toBe(false);

    useAppStore.getState().setOrbitBarExpanded(true);
    expect(useAppStore.getState().orbitBarExpanded).toBe(true);

    const sameRef = useAppStore.getState();
    useAppStore.getState().setOrbitBarExpanded(true);
    expect(useAppStore.getState()).toBe(sameRef);

    useAppStore.getState().toggleOrbitBar();
    expect(useAppStore.getState().orbitBarExpanded).toBe(false);
  });
});
