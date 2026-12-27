import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppStore } from '../../stores/appStore.ts';
import { useCalendarStore } from '../../stores/calendarStore.ts';
import { useNotesStore } from '../../stores/notesStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import type { OrbitRouteId } from '../../types/app.ts';
import { CALENDAR_PREVIEW_SEED } from '../calendar/calendarPreviewData.ts';
import { NOTES_PREVIEW_SEED } from '../notes/notesPreviewData.ts';
import { TASKS_PREVIEW_SEED } from '../tasks/tasksPreviewData.ts';
import { OrbitBarCompact } from './components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from './components/OrbitBarExpanded.tsx';
import {
  clampVolumePercent,
  isEditableEventTarget,
  isOrbitBarToggleShortcut,
  ORBIT_BAR_DEFAULT_PRESET,
  ORBIT_BAR_DEFAULT_VOLUME,
  type OrbitBarFocusPreset,
} from './orbitBarHelpers.ts';

const POPOVER_TRANSITION = {
  duration: 0.15,
  ease: [0.2, 0, 0, 1] as const,
};

/**
 * In-app Orbit Bar integrated inside the single main window TopBar.
 * Supports Compact and Expanded states, internal Ctrl+K / Esc shortcuts,
 * click-outside dismissal, and clean event listener teardown.
 */
export function OrbitBar() {
  const expanded = useAppStore((state) => state.orbitBarExpanded);
  const toggleOrbitBar = useAppStore((state) => state.toggleOrbitBar);
  const setOrbitBarExpanded = useAppStore((state) => state.setOrbitBarExpanded);
  const navigate = useAppStore((state) => state.navigate);
  const loadTasks = useTasksStore((state) => state.load);
  const loadNotes = useNotesStore((state) => state.load);
  const loadCalendar = useCalendarStore((state) => state.load);

  const [focusPreset, setFocusPreset] = useState<OrbitBarFocusPreset>(ORBIT_BAR_DEFAULT_PRESET);
  const [focusPreviewRunning, setFocusPreviewRunning] = useState(false);
  const [musicPreviewPlaying, setMusicPreviewPlaying] = useState(false);
  const [volumePercent, setVolumePercent] = useState(ORBIT_BAR_DEFAULT_VOLUME);
  const [muted, setMuted] = useState(false);
  const [openedAt, setOpenedAt] = useState<Date>(() => new Date());

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  // Ensure shared in-memory preview stores are hydrated once across all routes.
  useEffect(() => {
    const nowMs = Date.now();
    void loadTasks(TASKS_PREVIEW_SEED, nowMs);
    void loadNotes(NOTES_PREVIEW_SEED, nowMs);
    void loadCalendar(CALENDAR_PREVIEW_SEED, nowMs);
  }, [loadTasks, loadNotes, loadCalendar]);

  // Refresh clock snapshot only when expanding — avoids idle setInterval overhead.
  useEffect(() => {
    if (expanded) {
      setOpenedAt(new Date());
    }
  }, [expanded]);

  // Internal in-app keyboard shortcuts (Ctrl+K toggle, Esc collapse).
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isOrbitBarToggleShortcut(event)) {
        if (isEditableEventTarget(event.target)) return;
        event.preventDefault();
        toggleOrbitBar();
        return;
      }

      if (event.key === 'Escape' && useAppStore.getState().orbitBarExpanded) {
        event.preventDefault();
        setOrbitBarExpanded(false);
        triggerRef.current?.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [setOrbitBarExpanded, toggleOrbitBar]);

  // Click-outside dismissal while Expanded panel is open.
  useEffect(() => {
    if (!expanded) return;

    function handlePointerDown(event: PointerEvent) {
      const container = containerRef.current;
      if (!container) return;
      if (!(event.target instanceof Node)) return;
      if (container.contains(event.target)) return;
      // Ignore inline OrbitBarCompact triggers (e.g. on `#/orbit-bar`) so click-outside
      // does not race with the button's own toggle click handler.
      if (
        event.target instanceof Element &&
        event.target.closest('[data-orbit-bar-trigger="true"]')
      ) {
        return;
      }
      setOrbitBarExpanded(false);
    }

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [expanded, setOrbitBarExpanded]);

  function handleNavigate(route: OrbitRouteId) {
    navigate(route);
    setOrbitBarExpanded(false);
  }

  function handleChangeVolume(nextVolume: number) {
    const clamped = clampVolumePercent(nextVolume);
    setVolumePercent(clamped);
    if (muted && clamped > 0) {
      setMuted(false);
    }
  }

  return (
    <div ref={containerRef} className="relative flex shrink-0 items-center justify-center">
      <OrbitBarCompact
        ref={triggerRef}
        expanded={expanded}
        focusPreset={focusPreset}
        focusPreviewRunning={focusPreviewRunning}
        onToggle={toggleOrbitBar}
        panelId={panelId}
      />

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="orbit-bar-popover"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={POPOVER_TRANSITION}
            className="absolute top-[calc(100%+10px)] left-1/2 z-[var(--z-overlay)] flex max-h-[calc(100vh-var(--shell-header-height)-24px)] w-[min(432px,calc(100vw-2rem))] -translate-x-1/2 justify-center overflow-y-auto rounded-xl"
          >
            <OrbitBarExpanded
              panelId={panelId}
              now={openedAt}
              focusPreset={focusPreset}
              focusPreviewRunning={focusPreviewRunning}
              musicPreviewPlaying={musicPreviewPlaying}
              volumePercent={volumePercent}
              muted={muted}
              onSelectPreset={setFocusPreset}
              onToggleFocusPreview={() => setFocusPreviewRunning((prev) => !prev)}
              onResetFocusPreview={() => {
                setFocusPreviewRunning(false);
                setFocusPreset(ORBIT_BAR_DEFAULT_PRESET);
              }}
              onToggleMusicPreview={() => setMusicPreviewPlaying((prev) => !prev)}
              onChangeVolume={handleChangeVolume}
              onToggleMute={() => setMuted((prev) => !prev)}
              onNavigate={handleNavigate}
              onCollapse={() => {
                setOrbitBarExpanded(false);
                triggerRef.current?.focus();
              }}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
