import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppShell, ModulePlaceholder, Sidebar, TopBar } from '../components/layout';
import { DashboardView } from '../features/dashboard';
import { OrbitBarView } from '../features/orbit-bar';
import { useHashRouterSync } from '../hooks/useHashRouterSync.ts';
import { useAppStore } from '../stores/appStore.ts';
import { useThemeStore } from '../stores/themeStore.ts';
import { getRouteMeta } from './routes.ts';

const ROUTE_TRANSITION = {
  duration: 0.16,
  ease: [0.2, 0, 0, 1] as const,
};

export function App() {
  useHashRouterSync();

  const activeRoute = useAppStore((state) => state.activeRoute);
  const mode = useThemeStore((state) => state.mode);
  const currentModule = getRouteMeta(activeRoute);
  const isDashboard = currentModule.id === 'dashboard';
  const isOrbitBar = currentModule.id === 'orbit-bar';

  return (
    <MotionConfig reducedMotion="user">
      <AppShell
        sidebar={<Sidebar />}
        header={<TopBar />}
        footer={
          <>
            <span>
              Theme: <strong className="font-medium text-text-secondary capitalize">{mode}</strong>{' '}
              · In-memory (Theme Studio in Phase 6)
            </span>
            <span>
              {isDashboard
                ? 'Local-first · Single window · Phase 2.1 Dashboard (preview data)'
                : isOrbitBar
                  ? 'Local-first · Single window · Phase 2.2 Orbit Bar (preview UI)'
                  : 'Local-first · Single window · Placeholder module'}
            </span>
          </>
        }
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={currentModule.id}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={ROUTE_TRANSITION}
            className="flex w-full min-w-0 justify-center"
          >
            {isDashboard ? (
              <DashboardView />
            ) : isOrbitBar ? (
              <OrbitBarView />
            ) : (
              <ModulePlaceholder module={currentModule} />
            )}
          </motion.div>
        </AnimatePresence>
      </AppShell>
    </MotionConfig>
  );
}
