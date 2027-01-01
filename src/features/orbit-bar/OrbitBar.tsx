import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useAppStore } from '../../stores/appStore.ts';
import { useCalendarStore } from '../../stores/calendarStore.ts';
import { useFocusStore } from '../../stores/focusStore.ts';
import { useNotesStore } from '../../stores/notesStore.ts';
import { useOrbitBarStore } from '../../stores/orbitBarStore.ts';
import { useSystemStore } from '../../stores/systemStore.ts';
import { useTasksStore } from '../../stores/tasksStore.ts';
import {
  resolveEffectiveMode,
  resolvePresetForSelection,
  useThemeStore,
} from '../../stores/themeStore.ts';
import type { OrbitRouteId } from '../../types/app.ts';
import { resolveThemeTokens } from '../theme-studio/themePresets.ts';
import { CALENDAR_PREVIEW_SEED } from '../calendar/calendarPreviewData.ts';
import { NOTES_PREVIEW_SEED } from '../notes/notesPreviewData.ts';
import { TASKS_PREVIEW_SEED } from '../tasks/tasksPreviewData.ts';
import { OrbitBarCompact } from './components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from './components/OrbitBarExpanded.tsx';
import {
  clampOffsetToViewport,
  getAutoCollapseMs,
  getOrbitBarExpandedWidthPx,
  getOrbitBarTransitionDurationSec,
} from './orbitBarConfig.ts';
import {
  isEditableEventTarget,
  isOrbitBarToggleShortcut,
} from './orbitBarHelpers.ts';

/**
 * In-app Orbit Bar integrated inside the single main window TopBar.
 * Connected to `useOrbitBarStore` so applied Appearance, Position & Layout,
 * Content & Modules, Behavior & Interaction, and Integration settings directly
 * govern the live pill and expanded panel.
 */
export function OrbitBar() {
  const expanded = useAppStore((state) => state.orbitBarExpanded);
  const toggleOrbitBar = useAppStore((state) => state.toggleOrbitBar);
  const setOrbitBarExpanded = useAppStore((state) => state.setOrbitBarExpanded);
  const navigate = useAppStore((state) => state.navigate);
  const loadTasks = useTasksStore((state) => state.load);
  const loadNotes = useNotesStore((state) => state.load);
  const loadCalendar = useCalendarStore((state) => state.load);
  const timerState = useFocusStore((state) => state.timerState);
  const remainingSecs = useFocusStore((state) => state.remainingSecs);
  const presetMinutes = useFocusStore((state) => state.presetMinutes);
  const isCustomDuration = useFocusStore((state) => state.isCustomDuration);
  const selectPreset = useFocusStore((state) => state.selectPreset);
  const startFocus = useFocusStore((state) => state.start);
  const pauseFocus = useFocusStore((state) => state.pause);
  const resumeFocus = useFocusStore((state) => state.resume);
  const resetFocus = useFocusStore((state) => state.reset);

  const config = useOrbitBarStore((state) => state.config);
  const setSystemConsumerActive = useSystemStore((state) => state.setConsumerActive);
  const systemModuleEnabled = useMemo(
    () => config.modules.some((m) => m.id === 'system' && m.enabled),
    [config.modules],
  );
  const customThemes = useThemeStore((state) => state.customThemes);
  const appThemeMode = useThemeStore((state) => state.themeMode);
  const appReduceTransparency = useThemeStore((state) => state.reduceTransparency);

  const [openedAt, setOpenedAt] = useState<Date>(() => new Date());
  const [interactionTick, setInteractionTick] = useState(0);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);
  const panelId = useId();

  const { behavior, position, appearance } = config;
  const transitionDuration = getOrbitBarTransitionDurationSec(behavior);
  const autoCollapseMs = getAutoCollapseMs(behavior.autoCollapseAfter);
  const clampedOffsets = useMemo(
    () =>
      clampOffsetToViewport(
        position.horizontalOffset,
        position.verticalOffset,
        viewportWidth,
      ),
    [position.horizontalOffset, position.verticalOffset, viewportWidth],
  );

  const overrideThemeTokens = useMemo(() => {
    if (appearance.themeOverride === 'follow-app') {
      return undefined;
    }
    const preset = resolvePresetForSelection(
      appThemeMode,
      appearance.themeOverride,
      customThemes,
    );
    const custom = customThemes.find((t) => t.id === appearance.themeOverride);
    const effectiveMode = resolveEffectiveMode(
      appThemeMode,
      appearance.themeOverride,
      customThemes,
    );
    return resolveThemeTokens(
      { ...preset, baseMode: custom ? custom.baseMode : effectiveMode },
      custom?.accentColor ?? null,
      custom?.tokenOverrides ?? {},
      { reduceTransparency: behavior.reducedTransparency || appReduceTransparency },
    );
  }, [
    appearance.themeOverride,
    behavior.reducedTransparency,
    appThemeMode,
    appReduceTransparency,
    customThemes,
  ]);

  const registerInteraction = useCallback(() => {
    if (behavior.keepOpenWhileUsingControls) {
      setInteractionTick((tick) => tick + 1);
    }
  }, [behavior.keepOpenWhileUsingControls]);

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current !== null) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  // Track viewport width for safe horizontal offset clamping.
  useEffect(() => {
    function handleResize() {
      setViewportWidth(window.innerWidth);
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Ensure shared in-memory preview stores are hydrated once across all routes.
  useEffect(() => {
    const nowMs = Date.now();
    void loadTasks(TASKS_PREVIEW_SEED, nowMs);
    void loadNotes(NOTES_PREVIEW_SEED, nowMs);
    void loadCalendar(CALENDAR_PREVIEW_SEED, nowMs);
  }, [loadTasks, loadNotes, loadCalendar]);

  // Refresh clock snapshot only when expanding (no idle setInterval overhead).
  useEffect(() => {
    if (expanded) {
      setOpenedAt(new Date());
    }
  }, [expanded]);

  // Clear pending hover timer on unmount.
  useEffect(() => {
    return () => clearHoverCloseTimer();
  }, [clearHoverCloseTimer]);

  // Only poll lightweight system metrics for Orbit Bar when the System Status module is enabled.
  useEffect(() => {
    setSystemConsumerActive('orbit-bar', systemModuleEnabled);
    return () => {
      setSystemConsumerActive('orbit-bar', false);
    };
  }, [systemModuleEnabled, setSystemConsumerActive]);

  // Auto-collapse timer when configured.
  useEffect(() => {
    if (!expanded || autoCollapseMs === null) return;
    const timerId = window.setTimeout(() => {
      setOrbitBarExpanded(false);
    }, autoCollapseMs);
    return () => window.clearTimeout(timerId);
  }, [expanded, autoCollapseMs, interactionTick, setOrbitBarExpanded]);

  // Internal in-app keyboard shortcuts (Ctrl+K toggle, optional Esc collapse).
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (isOrbitBarToggleShortcut(event)) {
        if (isEditableEventTarget(event.target)) return;
        event.preventDefault();
        toggleOrbitBar();
        return;
      }

      if (
        event.key === 'Escape' &&
        behavior.collapseOnEscape &&
        useAppStore.getState().orbitBarExpanded
      ) {
        event.preventDefault();
        setOrbitBarExpanded(false);
        triggerRef.current?.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [behavior.collapseOnEscape, setOrbitBarExpanded, toggleOrbitBar]);

  // Click-outside dismissal while Expanded panel is open.
  useEffect(() => {
    if (!expanded || !behavior.collapseOnOutsideClick) return;

    function handlePointerDown(event: PointerEvent) {
      const container = containerRef.current;
      if (!container) return;
      if (!(event.target instanceof Node)) return;
      if (container.contains(event.target)) return;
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
  }, [expanded, behavior.collapseOnOutsideClick, setOrbitBarExpanded]);

  function handleNavigate(route: OrbitRouteId) {
    navigate(route);
    if (behavior.closeAfterQuickAction) {
      setOrbitBarExpanded(false);
    } else {
      registerInteraction();
    }
  }

  function handleToggleFocus() {
    if (timerState === 'running') {
      pauseFocus();
    } else if (timerState === 'paused') {
      resumeFocus();
    } else {
      startFocus();
    }
    registerInteraction();
  }

  function handleMouseEnter() {
    if (behavior.expandOn !== 'hover') return;
    clearHoverCloseTimer();
    setOrbitBarExpanded(true);
  }

  function handleMouseLeave() {
    if (behavior.expandOn !== 'hover') return;
    clearHoverCloseTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setOrbitBarExpanded(false);
    }, 180);
  }

  const expandedWidth = getOrbitBarExpandedWidthPx(appearance.barSize);
  const popoverAnchorClass =
    position.anchor === 'top-left'
      ? 'left-0'
      : position.anchor === 'top-right'
        ? 'right-0'
        : 'left-1/2 -translate-x-1/2';

  const pillShiftX = Math.round(clampedOffsets.x * 0.35);
  const popoverTopPx = Math.max(4, 10 + Math.round(clampedOffsets.y * 0.6));
  const transitionConfig =
    transitionDuration === 0
      ? { duration: 0 }
      : { duration: transitionDuration, ease: [0.2, 0, 0, 1] as const };

  return (
    <div
      ref={containerRef}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onPointerDownCapture={registerInteraction}
      style={{
        transform: pillShiftX === 0 ? undefined : `translateX(${pillShiftX}px)`,
      }}
      className="relative flex shrink-0 items-center justify-center"
    >
      <OrbitBarCompact
        ref={triggerRef}
        expanded={expanded}
        focusTimerState={timerState}
        focusRemainingSecs={remainingSecs}
        onToggle={toggleOrbitBar}
        panelId={panelId}
        overrideThemeTokens={overrideThemeTokens}
      />

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="orbit-bar-popover"
            initial={
              transitionDuration === 0
                ? { opacity: 1, y: 0, scale: 1 }
                : { opacity: 0, y: -6, scale: 0.98 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={
              transitionDuration === 0
                ? { opacity: 0, y: 0, scale: 1 }
                : { opacity: 0, y: -4, scale: 0.98 }
            }
            transition={transitionConfig}
            style={{
              top: `calc(100% + ${popoverTopPx}px)`,
              width: `min(${expandedWidth}px, calc(100vw - 2rem))`,
              maxHeight: position.adaptivePositioning
                ? 'calc(100vh - var(--shell-header-height) - 28px)'
                : undefined,
            }}
            className={`absolute z-[var(--z-overlay)] flex justify-center rounded-xl ${popoverAnchorClass} ${
              position.adaptivePositioning ? 'overflow-y-auto' : 'max-h-[calc(100vh-var(--shell-header-height)-24px)] overflow-y-auto'
            }`}
          >
            <OrbitBarExpanded
              panelId={panelId}
              now={openedAt}
              focusPreset={presetMinutes}
              focusIsCustom={isCustomDuration}
              focusTimerState={timerState}
              focusRemainingSecs={remainingSecs}
              onSelectPreset={(preset) => {
                selectPreset(preset);
                registerInteraction();
              }}
              onToggleFocus={handleToggleFocus}
              onResetFocus={() => {
                resetFocus();
                registerInteraction();
              }}
              onNavigate={handleNavigate}
              onCollapse={() => {
                setOrbitBarExpanded(false);
                triggerRef.current?.focus();
              }}
              overrideThemeTokens={overrideThemeTokens}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}
