import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('zustand', async (importOriginal) => {
  const actual = await importOriginal<typeof import('zustand')>();
  const create = ((createState: unknown) => {
    if (!createState) {
      return (fn: unknown) => create(fn as never);
    }
    const useBound = actual.create(createState as never);
    const wrapped = (selector?: (state: unknown) => unknown) =>
      selector ? selector(useBound.getState()) : useBound.getState();
    Object.assign(wrapped, useBound);
    return wrapped;
  }) as typeof actual.create;
  return { ...actual, create };
});
import { OrbitBarCompact } from '../src/features/orbit-bar/components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from '../src/features/orbit-bar/components/OrbitBarExpanded.tsx';
import {
  applyOrbitBarPreset,
  buildOrbitBarSurfaceStyle,
  createDefaultOrbitBarConfig,
  resolveCompactModules,
} from '../src/features/orbit-bar/orbitBarConfig.ts';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/registry.ts';
import { useOrbitBarStore } from '../src/stores/orbitBarStore.ts';
import { usePlaybackStore } from '../src/stores/playbackStore.ts';
import { useTasksStore } from '../src/stores/tasksStore.ts';

describe('orbit bar store: draft vs applied, presets, and reset', () => {
  beforeEach(() => {
    resetServices();
    setServices(createInMemoryServiceRegistry());
    useOrbitBarStore.getState().resetStore();
  });

  it('tracks draft changes separately from applied config and resets cleanly', async () => {
    await useOrbitBarStore.getState().hydrate();
    expect(useOrbitBarStore.getState().isDirty).toBe(false);
    expect(useOrbitBarStore.getState().config.appearance.barSize).toBe('default');

    useOrbitBarStore.getState().updateDraftAppearance({ barSize: 'expanded', transparency: 22 });
    expect(useOrbitBarStore.getState().isDirty).toBe(true);
    expect(useOrbitBarStore.getState().config.appearance.barSize).toBe('default');
    expect(useOrbitBarStore.getState().draftConfig.appearance.barSize).toBe('expanded');
    expect(useOrbitBarStore.getState().draftConfig.activePreset).toBe('custom');

    useOrbitBarStore.getState().resetDraft();
    expect(useOrbitBarStore.getState().isDirty).toBe(false);
    expect(useOrbitBarStore.getState().draftConfig.appearance.barSize).toBe('default');
    expect(useOrbitBarStore.getState().draftConfig.appearance.transparency).toBe(7);
  });

  it('switches across all 5 presets, marks custom on manual tweak, and persists on apply', async () => {
    await useOrbitBarStore.getState().hydrate();

    const presetExpectations = [
      { id: 'minimal', size: 'compact', compactVisual: true },
      { id: 'productivity', size: 'default', compactVisual: false },
      { id: 'media', size: 'default', compactVisual: false },
      { id: 'full', size: 'expanded', compactVisual: false },
      { id: 'custom', size: 'expanded', compactVisual: false },
    ] as const;

    for (const item of presetExpectations) {
      useOrbitBarStore.getState().selectPreset(item.id);
      const { draftConfig, isDirty } = useOrbitBarStore.getState();
      expect(draftConfig.activePreset).toBe(item.id);
      expect(draftConfig.appearance.barSize).toBe(item.size);
      expect(draftConfig.behavior.compactVisualMode).toBe(item.compactVisual);
      expect(isDirty).toBe(true);
    }

    useOrbitBarStore.getState().selectPreset('media');
    useOrbitBarStore.getState().updateDraftPosition({ anchor: 'top-right', horizontalOffset: -18 });
    expect(useOrbitBarStore.getState().draftConfig.activePreset).toBe('custom');
    expect(useOrbitBarStore.getState().draftConfig.position.anchor).toBe('top-right');

    await useOrbitBarStore.getState().applyDraft();
    expect(useOrbitBarStore.getState().isDirty).toBe(false);
    expect(useOrbitBarStore.getState().config.position.anchor).toBe('top-right');
    expect(useOrbitBarStore.getState().config.position.horizontalOffset).toBe(-18);

    // Re-hydrate from adapter confirms persistence.
    useOrbitBarStore.getState().resetStore();
    await useOrbitBarStore.getState().hydrate();
    expect(useOrbitBarStore.getState().config.position.anchor).toBe('top-right');
    expect(useOrbitBarStore.getState().config.position.horizontalOffset).toBe(-18);

    // Reset to defaults persists cleanly.
    await useOrbitBarStore.getState().resetToDefaults();
    expect(useOrbitBarStore.getState().config.position.anchor).toBe('top-center');
    expect(useOrbitBarStore.getState().config.position.verticalOffset).toBe(9);
  });

  it('keeps logo fixed and reorders only non-logo modules', () => {
    const store = useOrbitBarStore.getState();
    store.moveDraftModule('logo', 'down');
    expect(useOrbitBarStore.getState().draftConfig.modules[0].id).toBe('logo');

    store.moveDraftModule('focus', 'up');
    expect(useOrbitBarStore.getState().draftConfig.modules[0].id).toBe('logo');
    expect(useOrbitBarStore.getState().draftConfig.modules[1].id).toBe('focus');

    store.moveDraftModule('music', 'up');
    expect(useOrbitBarStore.getState().draftConfig.modules[1].id).toBe('music');
    expect(useOrbitBarStore.getState().draftConfig.modules[2].id).toBe('focus');
  });
});

describe('compact module priority and Music replacement rules', () => {
  it('caps compact items to 2 (or 1 in compact visual mode) and excludes expanded-only', () => {
    const cfg = createDefaultOrbitBarConfig();
    cfg.modules = [
      { id: 'logo', enabled: true, mode: 'detailed' },
      { id: 'datetime', enabled: true, mode: 'expanded-only' },
      { id: 'tasks', enabled: true, mode: 'compact' },
      { id: 'calendar', enabled: true, mode: 'compact' },
      { id: 'focus', enabled: true, mode: 'detailed' },
      { id: 'music', enabled: false, mode: 'detailed' },
      { id: 'notifications', enabled: false, mode: 'detailed' },
      { id: 'system', enabled: true, mode: 'compact' },
    ];
    cfg.integration.calendarNextEvent = true;

    const normal = resolveCompactModules(cfg, {
      focusTimerState: 'paused',
      isMusicActive: false,
      hasTrack: false,
    });
    expect(normal.showLogo).toBe(true);
    expect(normal.items.map((m) => m.id)).toEqual(['tasks', 'calendar']);

    cfg.behavior.compactVisualMode = true;
    const compact = resolveCompactModules(cfg, {
      focusTimerState: 'paused',
      isMusicActive: false,
      hasTrack: false,
    });
    expect(compact.items.map((m) => m.id)).toEqual(['tasks']);
  });

  it('replaces an idle Focus timer with Music Indicator when music is playing', () => {
    const cfg = createDefaultOrbitBarConfig();
    cfg.modules = [
      { id: 'logo', enabled: true, mode: 'detailed' },
      { id: 'focus', enabled: true, mode: 'detailed' },
      { id: 'tasks', enabled: true, mode: 'compact' },
      { id: 'music', enabled: true, mode: 'detailed' },
      { id: 'datetime', enabled: true, mode: 'expanded-only' },
      { id: 'calendar', enabled: false, mode: 'detailed' },
      { id: 'notifications', enabled: false, mode: 'detailed' },
      { id: 'system', enabled: false, mode: 'detailed' },
    ];

    const idleReplaced = resolveCompactModules(cfg, {
      focusTimerState: 'ready',
      isMusicActive: true,
      hasTrack: true,
    });
    expect(idleReplaced.items.map((m) => m.id)).toEqual(['music', 'tasks']);

    const runningPreserved = resolveCompactModules(cfg, {
      focusTimerState: 'running',
      isMusicActive: true,
      hasTrack: true,
    });
    expect(runningPreserved.items.map((m) => m.id)).toEqual(['focus', 'tasks']);
  });

  it('builds matte translucent surface styles without backdrop-filter blur', () => {
    const cfg = applyOrbitBarPreset(createDefaultOrbitBarConfig(), 'media');
    cfg.appearance.accentColor = '#38BDF8';
    cfg.appearance.showBorder = false;

    const style = buildOrbitBarSurfaceStyle(cfg, { isExpanded: false }) as Record<string, string>;
    expect(style.backdropFilter).toBeUndefined();
    expect(style.WebkitBackdropFilter).toBeUndefined();
    expect(style.borderWidth).toBe('0px');
    expect(style['--color-accent']).toBe('#38BDF8');

    cfg.behavior.reducedTransparency = true;
    const solidStyle = buildOrbitBarSurfaceStyle(cfg, { isExpanded: true }) as Record<string, string>;
    expect(solidStyle.backgroundImage).toBe('none');
  });
});

describe('live OrbitBarCompact & OrbitBarExpanded respect behavior and integration config', () => {
  beforeEach(() => {
    useOrbitBarStore.getState().resetStore();
    useTasksStore.setState({ tasks: [] });
    usePlaybackStore.setState((s) => ({
      ...s,
      queue: {
        sourceId: 'local',
        currentQueueItemId: 'q1',
        currentTrackId: 't1',
        currentSnapshotTitle: 'Midnight City',
        currentSnapshotArtist: 'M83',
        currentSnapshotDurationMs: 240_000,
        positionMs: 0,
        shuffleEnabled: false,
        repeatMode: 'off',
        cycleGeneration: 1,
        historyPointerId: null,
        priorityItems: [],
        regularItems: [],
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
      audio: {
        ...s.audio,
        state: 'playing',
        deviceDisconnected: false,
      },
    }));
  });

  it('renders Music replacing idle Focus in OrbitBarCompact and respects integration toggles', () => {
    const cfg = createDefaultOrbitBarConfig();
    cfg.integration.musicCurrentTrack = true;
    const htmlPlaying = renderToStaticMarkup(
      createElement(OrbitBarCompact, {
        expanded: false,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onToggle: () => {},
        configOverride: cfg,
      }),
    );
    expect(htmlPlaying).toContain('Midnight City');

    cfg.integration.musicShowIndicator = false;
    cfg.integration.focusShowTimer = false;
    const htmlHidden = renderToStaticMarkup(
      createElement(OrbitBarCompact, {
        expanded: false,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onToggle: () => {},
        configOverride: cfg,
      }),
    );
    expect(htmlHidden).not.toContain('Midnight City');
    expect(htmlHidden).not.toContain('25:00');
  });

  it('reflects integration, calendar shortcut, and widget toggles in OrbitBarExpanded', () => {
    const cfg = createDefaultOrbitBarConfig();
    cfg.integration.focusShowTimer = false;
    cfg.integration.musicQuickControls = false;
    cfg.integration.calendarShortcutAccess = false;
    cfg.integration.widgetsManageActive = false;
    cfg.integration.widgetsShowHideAll = false;
    cfg.integration.widgetsArrangeDesktop = false;

    const html = renderToStaticMarkup(
      createElement(OrbitBarExpanded, {
        now: new Date(2027, 0, 1, 14, 8),
        focusPreset: 25,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onSelectPreset: () => {},
        onToggleFocus: () => {},
        onResetFocus: () => {},
        onNavigate: () => {},
        onCollapse: () => {},
        configOverride: cfg,
      }),
    );

    expect(html).not.toContain('Focus preset duration');
    expect(html).not.toContain('Previous track');
    expect(html).not.toContain('Manage Widgets');
    expect(html).toContain('Create note');
    expect(html).toContain('Midnight City');
  });
});
