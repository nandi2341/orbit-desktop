import { useEffect } from 'react';
import { parseRouteFromHash, toRouteHash } from '../app/routes.ts';
import { useAppStore } from '../stores/appStore.ts';

/**
 * Synchronizes URL hash navigation (`#/dashboard`, `#/notes`, etc.) with Zustand.
 * Supports deep links and Back/Forward history in Tauri WebView without reloads
 * or external router dependencies.
 */
export function useHashRouterSync(): void {
  const setRouteFromHash = useAppStore((state) => state.setRouteFromHash);

  useEffect(() => {
    const syncFromHash = () => {
      const parsed = parseRouteFromHash(window.location.hash);
      setRouteFromHash(parsed);
    };

    if (!window.location.hash) {
      const initialRoute = useAppStore.getState().activeRoute;
      window.history.replaceState(null, '', toRouteHash(initialRoute));
    } else {
      syncFromHash();
    }

    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [setRouteFromHash]);
}
