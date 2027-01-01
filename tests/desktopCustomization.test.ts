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

import { TopBar } from '../src/components/layout/TopBar.tsx';
import {
  buildCursorSvg,
  generateAllCursorCssVars,
  generateCursorAsset,
} from '../src/features/desktop-customization/cursorEngine.ts';
import { DesktopCustomizationTab } from '../src/features/desktop-customization/DesktopCustomizationTab.tsx';
import { SingularityCompanion } from '../src/features/desktop-customization/SingularityCompanion.tsx';
import { OrbitBarCompact } from '../src/features/orbit-bar/components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from '../src/features/orbit-bar/components/OrbitBarExpanded.tsx';
import { createDefaultOrbitBarConfig } from '../src/features/orbit-bar/orbitBarConfig.ts';
import { AboutOrbitTab } from '../src/features/settings/AboutOrbitTab.tsx';
import { GeneralTab } from '../src/features/settings/GeneralTab.tsx';
import { NotificationsTab } from '../src/features/settings/NotificationsTab.tsx';
import {
  createInMemoryServiceRegistry,
  resetServices,
  setServices,
} from '../src/services/registry.ts';
import { useDesktopCustomizationStore } from '../src/stores/desktopCustomizationStore.ts';
import { useNotificationsStore } from '../src/stores/notificationsStore.ts';
import {
  CURSOR_PACKS,
  CURSOR_STATES,
  createDefaultCursorConfig,
  SINGULARITY_PRESETS,
} from '../src/types/desktopCustomization.ts';
import type { CalendarEvent } from '../src/types/calendar.ts';
import type { HabitsOverview } from '../src/types/habits.ts';

describe('Cursor Engine: 4 packs, 10 states, dynamic SVG data URI', () => {
  it('generates valid SVG data URIs across all 4 cursor packs and 10 states', () => {
    expect(CURSOR_PACKS).toHaveLength(4);
    expect(CURSOR_STATES).toHaveLength(10);

    for (const pack of CURSOR_PACKS) {
      for (const state of CURSOR_STATES) {
        const cfg = {
          ...createDefaultCursorConfig(),
          pack: pack.id,
          previewState: state.id,
        };
        const asset = generateCursorAsset(cfg, state.id);
        expect(asset.svg.startsWith('<svg ')).toBe(true);
        expect(asset.dataUri.startsWith('data:image/svg+xml;utf8,')).toBe(true);
        expect(asset.cssValue).toContain('url("data:image/svg+xml;utf8,');
        expect(asset.size).toBe(32);
      }
    }
  });

  it('reflects size, accentColor, and highVisibility in generated SVG markup', () => {
    const base = createDefaultCursorConfig();
    const customSvg = buildCursorSvg(
      { ...base, size: 44, accentColor: '#2DD4BF', highVisibility: false },
      'default',
    );
    expect(customSvg).toContain('width="44"');
    expect(customSvg).toContain('height="44"');
    expect(customSvg).toContain('#2DD4BF');

    const hiVisSvg = buildCursorSvg(
      { ...base, size: 36, accentColor: '#2DD4BF', highVisibility: true },
      'default',
    );
    expect(hiVisSvg).toContain('width="36"');
    expect(hiVisSvg).toContain('#FFFFFF');
    expect(hiVisSvg).toContain('#020617');
    expect(hiVisSvg).not.toContain('<feGaussianBlur');

    const allVars = generateAllCursorCssVars(base);
    expect(Object.keys(allVars)).toContain('--orbit-cursor-default');
    expect(Object.keys(allVars)).toContain('--orbit-cursor-link');
    expect(Object.keys(allVars)).toContain('--orbit-cursor-diagonal');
  });
});

describe('Desktop Customization store: draft vs applied, presets, and restore default', () => {
  beforeEach(() => {
    resetServices();
    setServices(createInMemoryServiceRegistry());
    useDesktopCustomizationStore.getState().resetStore();
    useNotificationsStore.getState().resetStore();
  });

  it('separates cursor draft from applied state, persists on apply, and restores defaults', async () => {
    await useDesktopCustomizationStore.getState().hydrate();
    expect(useDesktopCustomizationStore.getState().cursorDirty).toBe(false);

    useDesktopCustomizationStore.getState().selectDraftCursorPack('aurora');
    useDesktopCustomizationStore.getState().updateDraftCursor({
      size: 42,
      accentColor: '#38BDF8',
      highVisibility: true,
    });

    const dirtyState = useDesktopCustomizationStore.getState();
    expect(dirtyState.cursorDirty).toBe(true);
    expect(dirtyState.cursor.pack).toBe('orbital-glass');
    expect(dirtyState.draftCursor.pack).toBe('aurora');
    expect(dirtyState.draftCursor.size).toBe(42);

    // Reset draft restores applied state without wiping storage.
    useDesktopCustomizationStore.getState().resetCursorDraft();
    expect(useDesktopCustomizationStore.getState().cursorDirty).toBe(false);
    expect(useDesktopCustomizationStore.getState().draftCursor.pack).toBe('orbital-glass');

    // Apply draft persists across re-hydration.
    useDesktopCustomizationStore.getState().selectDraftCursorPack('singularity');
    useDesktopCustomizationStore.getState().updateDraftCursor({ size: 28 });
    await useDesktopCustomizationStore.getState().applyCursorDraft();
    expect(useDesktopCustomizationStore.getState().cursorDirty).toBe(false);
    expect(useDesktopCustomizationStore.getState().cursor.pack).toBe('singularity');

    useDesktopCustomizationStore.getState().resetStore();
    await useDesktopCustomizationStore.getState().hydrate();
    expect(useDesktopCustomizationStore.getState().cursor.pack).toBe('singularity');
    expect(useDesktopCustomizationStore.getState().cursor.size).toBe(28);

    // Restore default cursor resets cursor only.
    await useDesktopCustomizationStore.getState().restoreDefaultCursor();
    expect(useDesktopCustomizationStore.getState().cursor.pack).toBe('orbital-glass');
    expect(useDesktopCustomizationStore.getState().cursor.size).toBe(32);
  });

  it('switches across all 5 Singularity presets, handles eco/pause/position, and renders companion conditionally', async () => {
    await useDesktopCustomizationStore.getState().hydrate();
    expect(SINGULARITY_PRESETS).toHaveLength(5);

    for (const preset of SINGULARITY_PRESETS) {
      useDesktopCustomizationStore.getState().selectDraftSingularityPreset(preset.id);
      const { draftSingularity, singularityDirty } =
        useDesktopCustomizationStore.getState();
      expect(draftSingularity.preset).toBe(preset.id);
      expect(draftSingularity.size).toBe(preset.defaults.size);
      if (preset.id !== 'standard') {
        expect(singularityDirty).toBe(true);
      }
    }

    useDesktopCustomizationStore.getState().updateDraftSingularity({
      ecoMode: true,
      pauseAnimation: true,
      desktopPosition: 4,
      showCompanion: true,
    });
    expect(useDesktopCustomizationStore.getState().draftSingularity.desktopPosition).toBe(4);
    expect(useDesktopCustomizationStore.getState().draftSingularity.ecoMode).toBe(true);
    expect(useDesktopCustomizationStore.getState().draftSingularity.pauseAnimation).toBe(true);

    // Companion hidden before apply.
    expect(renderToStaticMarkup(createElement(SingularityCompanion))).toBe('');

    await useDesktopCustomizationStore.getState().applySingularityDraft();
    const companionHtml = renderToStaticMarkup(createElement(SingularityCompanion));
    expect(companionHtml).toContain('data-testid="singularity-companion"');
    expect(companionHtml).toContain('data-grid-position="4"');
  });

  it('saves General and Notifications preferences immediately and updates UI', async () => {
    await useDesktopCustomizationStore.getState().hydrate();
    await useDesktopCustomizationStore.getState().updateGeneral({
      displayName: 'Alex',
      showOrbitBar: false,
      focusWidget: true,
      musicWidget: true,
    });
    await useDesktopCustomizationStore.getState().updateNotifications({
      unreadIndicator: false,
      upcomingEvents: true,
      dailyHabits: false,
    });

    const st = useDesktopCustomizationStore.getState();
    expect(st.general.displayName).toBe('Alex');
    expect(st.general.showOrbitBar).toBe(false);
    expect(st.general.focusWidget).toBe(true);
    expect(st.general.musicWidget).toBe(true);
    expect(st.notifications.unreadIndicator).toBe(false);
    expect(st.notifications.dailyHabits).toBe(false);

    const generalHtml = renderToStaticMarkup(
      createElement(GeneralTab, {
        onOpenOrbitBarSettings: () => {},
        onOpenWidgetCenter: () => {},
      }),
    );
    expect(generalHtml).toContain('Alex');
    expect(generalHtml).toContain('Show Orbit Bar');
    expect(generalHtml).toContain('Orbit Bar settings');
    expect(generalHtml).toContain('Widget Center');
    expect(generalHtml).toContain('Focus widget');
    expect(generalHtml).toContain('Music widget');

    const notifHtml = renderToStaticMarkup(createElement(NotificationsTab));
    expect(notifHtml).toContain('Unread indicator');
    expect(notifHtml).toContain('Upcoming events');
    expect(notifHtml).toContain('Daily habits');

    const aboutHtml = renderToStaticMarkup(createElement(AboutOrbitTab));
    expect(aboutHtml).toContain('ORBIT');
    expect(aboutHtml).toContain('v0.1.0');
    expect(aboutHtml).toContain('SQLite v14');
    expect(aboutHtml).toContain('Local-first');
    expect(aboutHtml).toContain('Ctrl + K');

    const desktopHtml = renderToStaticMarkup(createElement(DesktopCustomizationTab));
    expect(desktopHtml).toContain('Cursor Studio');
    expect(desktopHtml).toContain('ORBIT Singularity');
    expect(desktopHtml).toContain('Apply changes');
    expect(desktopHtml).toContain('ORBIT preview only');
  });
});

describe('Notifications store: live sync to TopBar bell and OrbitBar', () => {
  beforeEach(() => {
    resetServices();
    setServices(createInMemoryServiceRegistry());
    useDesktopCustomizationStore.getState().resetStore();
    useNotificationsStore.getState().resetStore();
  });

  it('aggregates Calendar, Habits, and Focus notifications and syncs unread dot to TopBar and OrbitBar', async () => {
    const nowMs = new Date('2027-01-01T10:00:00.000Z').getTime();
    const events: CalendarEvent[] = [
      {
        id: 'evt-1',
        title: 'Design sync',
        description: '',
        startAt: '2027-01-01T12:00:00.000Z',
        endAt: '2027-01-01T13:00:00.000Z',
        allDay: false,
        location: null,
        label: null,
        category: 'meeting',
        recurrence: null,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ];
    const habitsOverview: HabitsOverview = {
      habits: [],
      summary: {
        todayDate: '2027-01-01',
        todayTotal: 3,
        todayCompleted: 1,
        todayRemaining: 2,
        todayPercent: 33,
        weekPercent: 50,
        weekDays: [],
      },
    };

    useNotificationsStore.getState().syncFromSources({
      events,
      habitsOverview,
      lastFocusMessage: 'Completed "Deep work" (25 min).',
      preferences: {
        unreadIndicator: true,
        upcomingEvents: true,
        dailyHabits: true,
      },
      nowMs,
    });

    expect(useNotificationsStore.getState().items).toHaveLength(3);
    expect(useNotificationsStore.getState().unreadCount).toBe(3);

    // TopBar shows unread dot when unreadIndicator is ON.
    const topBarWithDot = renderToStaticMarkup(createElement(TopBar));
    expect(topBarWithDot).toContain('data-testid="topbar-unread-dot"');

    // OrbitBarCompact & OrbitBarExpanded display real unread count (3).
    const orbitCfg = createDefaultOrbitBarConfig();
    orbitCfg.modules = [
      { id: 'logo', enabled: true, mode: 'detailed' },
      { id: 'notifications', enabled: true, mode: 'detailed' },
      { id: 'focus', enabled: false, mode: 'detailed' },
      { id: 'music', enabled: false, mode: 'detailed' },
      { id: 'datetime', enabled: false, mode: 'expanded-only' },
      { id: 'tasks', enabled: false, mode: 'expanded-only' },
      { id: 'calendar', enabled: false, mode: 'detailed' },
      { id: 'system', enabled: false, mode: 'detailed' },
    ];
    orbitCfg.integration.notificationsShowIndicator = true;
    orbitCfg.integration.notificationsVisibility = 'always';

    const compactHtml = renderToStaticMarkup(
      createElement(OrbitBarCompact, {
        expanded: false,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onToggle: () => {},
        configOverride: orbitCfg,
      }),
    );
    expect(compactHtml).toContain('>3<');

    const expandedHtml = renderToStaticMarkup(
      createElement(OrbitBarExpanded, {
        now: new Date(nowMs),
        focusPreset: 25,
        focusTimerState: 'ready',
        focusRemainingSecs: 1500,
        onSelectPreset: () => {},
        onToggleFocus: () => {},
        onResetFocus: () => {},
        onNavigate: () => {},
        onCollapse: () => {},
        configOverride: orbitCfg,
      }),
    );
    expect(expandedHtml).toContain('3 unread alerts');

    // Turning off unreadIndicator hides dot on TopBar.
    await useDesktopCustomizationStore.getState().updateNotifications({
      unreadIndicator: false,
    });
    const topBarNoDot = renderToStaticMarkup(createElement(TopBar));
    expect(topBarNoDot).not.toContain('data-testid="topbar-unread-dot"');

    // Mark all read clears unread count.
    useNotificationsStore.getState().markAllAsRead();
    expect(useNotificationsStore.getState().unreadCount).toBe(0);
  });
});
