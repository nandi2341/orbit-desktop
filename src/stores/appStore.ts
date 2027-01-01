import { create } from 'zustand';
import { DEFAULT_ROUTE, parseRouteFromHash, toRouteHash } from '../app/routes.ts';
import type { OrbitRouteId } from '../types/app.ts';
import type { MusicViewKey } from '../types/music.ts';

export interface ReturnRouteTarget {
  route: OrbitRouteId;
  musicSubView?: MusicViewKey;
}

function readInitialRoute(): OrbitRouteId {
  if (typeof window === 'undefined') return DEFAULT_ROUTE;
  return parseRouteFromHash(window.location.hash);
}

interface AppShellState {
  activeRoute: OrbitRouteId;
  pendingSettingsTab: string | null;
  returnRoute: ReturnRouteTarget | null;
  sidebarCollapsed: boolean;
  orbitBarExpanded: boolean;
  navigate: (route: OrbitRouteId) => void;
  openSettingsTab: (tab: string) => void;
  consumePendingSettingsTab: () => void;
  setReturnRoute: (target: ReturnRouteTarget | null) => void;
  clearReturnRoute: () => void;
  setRouteFromHash: (route: OrbitRouteId) => void;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleOrbitBar: () => void;
  setOrbitBarExpanded: (expanded: boolean) => void;
}

/**
 * Minimal global shell state for single-window navigation, sidebar layout,
 * and in-app Orbit Bar expand/collapse visibility.
 * Business/module data stays out of this store until each corresponding phase.
 */
export const useAppStore = create<AppShellState>((set) => ({
  activeRoute: readInitialRoute(),
  pendingSettingsTab: null,
  returnRoute: null,
  sidebarCollapsed: false,
  orbitBarExpanded: false,

  navigate: (route) => {
    if (typeof window !== 'undefined') {
      const targetHash = toRouteHash(route);
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    set({ activeRoute: route, orbitBarExpanded: false });
  },

  openSettingsTab: (tab) => {
    if (typeof window !== 'undefined') {
      const targetHash = toRouteHash('settings');
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
    set({ activeRoute: 'settings', pendingSettingsTab: tab, orbitBarExpanded: false });
  },

  consumePendingSettingsTab: () => {
    set({ pendingSettingsTab: null });
  },

  setReturnRoute: (target) => {
    set({ returnRoute: target });
  },

  clearReturnRoute: () => {
    set({ returnRoute: null });
  },

  setRouteFromHash: (route) => {
    set((state) => (state.activeRoute === route ? state : { activeRoute: route }));
  },

  toggleSidebar: () => {
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed }));
  },

  setSidebarCollapsed: (collapsed) => {
    set((state) =>
      state.sidebarCollapsed === collapsed ? state : { sidebarCollapsed: collapsed },
    );
  },

  toggleOrbitBar: () => {
    set((state) => ({ orbitBarExpanded: !state.orbitBarExpanded }));
  },

  setOrbitBarExpanded: (expanded) => {
    set((state) =>
      state.orbitBarExpanded === expanded ? state : { orbitBarExpanded: expanded },
    );
  },
}));
