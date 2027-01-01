import { useEffect, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { AppShell, ModulePlaceholder, Sidebar, TopBar } from '../components/layout';
import { CalendarView } from '../features/calendar';
import { DashboardView } from '../features/dashboard';
import { SingularityCompanion } from '../features/desktop-customization';
import { FocusView } from '../features/focus';
import { HabitsView } from '../features/habits';
import { MusicView, PersistentPlayerBar } from '../features/music';
import { NotesView } from '../features/notes';
import { OrbitBarView } from '../features/orbit-bar';
import { GlobalMiniWidgets, SettingsView } from '../features/settings';
import { SystemView } from '../features/system';
import { TasksView } from '../features/tasks';
import { WidgetArrangeOverlay, WidgetCenterTab } from '../features/widget-center';
import { useHashRouterSync } from '../hooks/useHashRouterSync.ts';
import { useMusicEventSync } from '../hooks/useMusicEventSync.ts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts.ts';
import { getServices, isSqlitePersistence } from '../services/registry.ts';
import { useAppStore } from '../stores/appStore.ts';
import { useCalendarStore } from '../stores/calendarStore.ts';
import { useDesktopCustomizationStore } from '../stores/desktopCustomizationStore.ts';
import { useFocusStore } from '../stores/focusStore.ts';
import { useHabitsStore } from '../stores/habitsStore.ts';
import { useNotificationsStore } from '../stores/notificationsStore.ts';
import { useOrbitBarStore } from '../stores/orbitBarStore.ts';
import { usePlaybackStore } from '../stores/playbackStore.ts';
import { useThemeStore } from '../stores/themeStore.ts';
import { useWidgetCenterStore } from '../stores/widgetCenterStore.ts';
import { getRouteMeta } from './routes.ts';

const ROUTE_TRANSITION = {
  duration: 0.16,
  ease: [0.2, 0, 0, 1] as const,
};

export function App() {
  useHashRouterSync();
  useMusicEventSync();
  usePlaybackShortcuts();

  const activeRoute = useAppStore((state) => state.activeRoute);
  const mode = useThemeStore((state) => state.mode);
  const reduceMotion = useThemeStore((state) => state.reduceMotion);
  const themeInitialized = useThemeStore((state) => state.initialized);
  const hydrateTheme = useThemeStore((state) => state.hydrate);
  const orbitBarInitialized = useOrbitBarStore((state) => state.initialized);
  const hydrateOrbitBar = useOrbitBarStore((state) => state.hydrate);
  const widgetCenterInitialized = useWidgetCenterStore((state) => state.initialized);
  const hydrateWidgetCenter = useWidgetCenterStore((state) => state.hydrate);
  const customizationInitialized = useDesktopCustomizationStore(
    (state) => state.initialized,
  );
  const hydrateCustomization = useDesktopCustomizationStore(
    (state) => state.hydrate,
  );
  const notificationPrefs = useDesktopCustomizationStore(
    (state) => state.notifications,
  );
  const calendarEvents = useCalendarStore((state) => state.events);
  const habitsOverview = useHabitsStore((state) => state.overview);
  const loadHabitsOverview = useHabitsStore((state) => state.loadOverview);
  const lastFocusCompletedMessage = useFocusStore(
    (state) => state.lastCompletedMessage,
  );
  const syncNotifications = useNotificationsStore((state) => state.syncFromSources);
  const hasActiveTrack = usePlaybackStore(
    (state) => Boolean(state.queue?.currentTrackId || state.queue?.currentSnapshotTitle),
  );
  const playbackInitialized = usePlaybackStore((state) => state.initialized);
  const hydratePlayback = usePlaybackStore((state) => state.hydrate);
  const [databaseError, setDatabaseError] = useState<string | null>(null);
  const sqliteActive = isSqlitePersistence();
  const currentModule = getRouteMeta(activeRoute);
  const isDashboard = currentModule.id === 'dashboard';
  const isOrbitBar = currentModule.id === 'orbit-bar';
  const isNotes = currentModule.id === 'notes';
  const isTasks = currentModule.id === 'tasks';
  const isCalendar = currentModule.id === 'calendar';
  const isMusic = currentModule.id === 'music';
  const isFocus = currentModule.id === 'focus';
  const isHabits = currentModule.id === 'habits';
  const isSystem = currentModule.id === 'system';
  const isWidgets = currentModule.id === 'widgets';
  const isSettings = currentModule.id === 'settings';
  const showPlayerBar = isMusic || hasActiveTrack;

  // Hydrate persisted appearance & custom themes once at app startup.
  useEffect(() => {
    if (!themeInitialized) {
      void hydrateTheme();
    }
  }, [themeInitialized, hydrateTheme]);

  // Hydrate persisted Orbit Bar configuration once at app startup.
  useEffect(() => {
    if (!orbitBarInitialized) {
      void hydrateOrbitBar();
    }
  }, [orbitBarInitialized, hydrateOrbitBar]);

  // Hydrate persisted Widget Center settings once at app startup.
  useEffect(() => {
    if (!widgetCenterInitialized) {
      void hydrateWidgetCenter();
    }
  }, [widgetCenterInitialized, hydrateWidgetCenter]);

  // Hydrate persisted Desktop Customization, General & Notification preferences once at startup.
  useEffect(() => {
    if (!customizationInitialized) {
      void hydrateCustomization();
    }
  }, [customizationInitialized, hydrateCustomization]);

  // Hydrate habits overview when daily habits reminders are active so Notifications stay live.
  useEffect(() => {
    if (notificationPrefs.dailyHabits && habitsOverview === null) {
      void loadHabitsOverview();
    }
  }, [notificationPrefs.dailyHabits, habitsOverview, loadHabitsOverview]);

  // Recompute live local notifications whenever Calendar, Habits, Focus, or preferences change.
  useEffect(() => {
    syncNotifications({
      events: calendarEvents,
      habitsOverview,
      lastFocusMessage: lastFocusCompletedMessage,
      preferences: notificationPrefs,
    });
  }, [
    calendarEvents,
    habitsOverview,
    lastFocusCompletedMessage,
    notificationPrefs,
    syncNotifications,
  ]);

  // Hydrate shared playback state once at app startup (always restored paused).
  useEffect(() => {
    if (!playbackInitialized) {
      void hydratePlayback();
    }
  }, [playbackInitialized, hydratePlayback]);

  useEffect(() => {
    if (!sqliteActive) return;
    const dbClient = getServices().database;
    if (!dbClient) return;

    let cancelled = false;
    void dbClient
      .getHealth()
      .then((health) => {
        if (!cancelled && !health.ready) {
          setDatabaseError(
            health.message ??
              'Local database could not be initialized. Your existing data file has been preserved untouched.',
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDatabaseError(
            'Unable to verify local database status. Your existing data file has been preserved untouched.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [sqliteActive]);

  const storageLabel = sqliteActive ? 'local SQLite' : 'in-memory preview';

  return (
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'user'}>
      <AppShell
        sidebar={<Sidebar />}
        header={<TopBar />}
        playerBar={showPlayerBar ? <PersistentPlayerBar /> : undefined}
        footer={
          <>
            <span>
              Theme: <strong className="font-medium text-text-secondary capitalize">{mode}</strong>{' '}
              · {sqliteActive ? 'Saved in SQLite' : 'In-memory preview'}
            </span>
            <span>
              {isDashboard
                ? `Local-first · Single window · Dashboard (${storageLabel})`
                : isOrbitBar
                  ? `Local-first · Single window · Orbit Bar (${storageLabel})`
                  : isNotes
                    ? `Local-first · Single window · Notes (${storageLabel})`
                    : isTasks
                      ? `Local-first · Single window · Tasks (${storageLabel})`
                      : isCalendar
                        ? `Local-first · Single window · Calendar (${storageLabel})`
                        : isMusic
                          ? `Local-first · Single window · Music (${storageLabel})`
                          : isFocus
                            ? `Local-first · Single window · Focus (${storageLabel})`
                            : isHabits
                              ? `Local-first · Single window · Habits (${storageLabel})`
                              : isSystem
                                ? `Local-first · Single window · System (${storageLabel})`
                                : isWidgets
                                  ? `Local-first · Single window · Widget Center (${storageLabel})`
                                  : isSettings
                                    ? `Local-first · Single window · Settings (${storageLabel})`
                                    : 'Local-first · Single window · Placeholder module'}
            </span>
          </>
        }
      >
        <div
          className={
            isOrbitBar
              ? 'flex w-full min-w-0 flex-1 flex-col items-center gap-3'
              : 'flex w-full min-w-0 flex-col items-center gap-3'
          }
        >
          {databaseError ? (
            <div
              role="alert"
              className="flex w-full max-w-[1280px] items-center gap-2.5 rounded-lg border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger"
            >
              <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
              <span>{databaseError}</span>
            </div>
          ) : null}

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={currentModule.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={ROUTE_TRANSITION}
              className={
                isOrbitBar
                  ? 'flex w-full min-w-0 flex-1 items-center justify-center'
                  : 'flex w-full min-w-0 justify-center'
              }
            >
              {isDashboard ? (
                <DashboardView />
              ) : isOrbitBar ? (
                <OrbitBarView />
              ) : isNotes ? (
                <NotesView />
              ) : isTasks ? (
                <TasksView />
              ) : isCalendar ? (
                <CalendarView />
              ) : isMusic ? (
                <MusicView />
              ) : isFocus ? (
                <FocusView />
              ) : isHabits ? (
                <HabitsView />
              ) : isSystem ? (
                <SystemView />
              ) : isWidgets ? (
                <div className="flex w-full max-w-[1280px] min-w-0 flex-col">
                  <WidgetCenterTab
                    onOpenThemeStudio={() => {
                      useAppStore.getState().openSettingsTab('theme-studio');
                    }}
                  />
                </div>
              ) : isSettings ? (
                <SettingsView />
              ) : (
                <ModulePlaceholder module={currentModule} />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
        <SingularityCompanion />
        <GlobalMiniWidgets />
        <WidgetArrangeOverlay />
      </AppShell>
    </MotionConfig>
  );
}
