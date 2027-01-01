import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildWidgetSurfaceStyle,
  createDefaultWidgetCenterConfig,
  getWidgetCenterCounts,
  getWidgetPresenceStatus,
  snapWidgetCoords,
  WIDGET_CATALOG,
} from '../src/features/widget-center/widgetCenterConfig.ts';
import { createInMemoryWidgetCenterClient } from '../src/services/in-memory/widgetCenterAdapter.ts';
import { createInMemoryServiceRegistry, setServices } from '../src/services/registry.ts';
import { useWidgetCenterStore } from '../src/stores/widgetCenterStore.ts';

describe('Widget Center (Phase 13)', () => {
  beforeEach(async () => {
    setServices(
      createInMemoryServiceRegistry({
        now: () => '2027-01-01T10:00:00.000Z',
      }),
    );
    useWidgetCenterStore.getState().resetStore();
    await useWidgetCenterStore.getState().hydrate();
  });

  it('exposes all 9 catalog widgets with matching default status counts', () => {
    expect(WIDGET_CATALOG).toHaveLength(9);
    const config = useWidgetCenterStore.getState().config;
    expect(getWidgetCenterCounts(config)).toEqual({
      available: 9,
      active: 4,
      hidden: 1,
      inactive: 4,
    });
    expect(getWidgetPresenceStatus(config, 'clock-date')).toBe('active');
    expect(getWidgetPresenceStatus(config, 'habits')).toBe('hidden');
    expect(getWidgetPresenceStatus(config, 'notes')).toBe('inactive');
    expect(getWidgetPresenceStatus(config, 'music-player')).toBe('inactive');
    expect(getWidgetPresenceStatus(config, 'system-monitor')).toBe('inactive');
    expect(getWidgetPresenceStatus(config, 'orbit-singularity')).toBe('inactive');
  });

  it('adds, toggles, reorders, and removes widgets in Active Widgets stack', async () => {
    const store = useWidgetCenterStore.getState();

    await store.addWidget('notes');
    let active = useWidgetCenterStore.getState().config.activeWidgets;
    expect(active[0].id).toBe('notes');
    expect(active[0].visible).toBe(true);

    await store.moveWidgetOrder('notes', 'down');
    active = useWidgetCenterStore.getState().config.activeWidgets;
    expect(active[1].id).toBe('notes');

    await store.toggleWidgetVisible('notes', false);
    expect(getWidgetPresenceStatus(useWidgetCenterStore.getState().config, 'notes')).toBe('hidden');

    await store.setAllWidgetsVisible(false);
    expect(getWidgetCenterCounts(useWidgetCenterStore.getState().config).active).toBe(0);

    await store.setAllWidgetsVisible(true);
    expect(getWidgetCenterCounts(useWidgetCenterStore.getState().config).hidden).toBe(0);

    await store.removeWidget('notes');
    expect(getWidgetPresenceStatus(useWidgetCenterStore.getState().config, 'notes')).toBe(
      'inactive',
    );
  });

  it('builds translucent matte surface styles without backdrop-filter blur', () => {
    const defaults = createDefaultWidgetCenterConfig();

    const glassStyle = buildWidgetSurfaceStyle(defaults.appearance, {
      behavior: defaults.behavior,
    });
    expect(glassStyle).not.toHaveProperty('backdropFilter');
    expect(glassStyle).not.toHaveProperty('WebkitBackdropFilter');
    expect(String(glassStyle.backgroundColor)).toContain('color-mix');
    expect(glassStyle.borderRadius).toBe('16px');

    // Eco mode simplifies visual effects and disables shadows.
    const ecoStyle = buildWidgetSurfaceStyle(defaults.appearance, {
      behavior: { ...defaults.behavior, ecoMode: true },
    });
    expect(ecoStyle.boxShadow).toBe('none');
    expect(ecoStyle.backgroundImage).toBe('none');

    // Per-widget custom override takes precedence over global appearance.
    const customStyle = buildWidgetSurfaceStyle(defaults.appearance, {
      customStyle: {
        visualStyle: 'solid',
        opacity: 80,
        glassTransparency: null,
        backgroundIntensity: null,
        borderRadius: 8,
        shadowIntensity: 0,
        accentColor: '#F472B6',
        backgroundTint: null,
      },
      behavior: defaults.behavior,
    });
    expect(customStyle.opacity).toBe(0.8);
    expect(customStyle.borderRadius).toBe('8px');
    expect(customStyle.boxShadow).toBe('none');
    expect((customStyle as Record<string, string>)['--color-accent']).toBe('#F472B6');
  });

  it('updates behavior flags and restores default widget positions', async () => {
    const store = useWidgetCenterStore.getState();

    await store.updateBehavior({
      ecoMode: true,
      reducedRefreshActivity: true,
      lockPosition: true,
      startWithWindows: true,
      clickThroughMode: true,
    });
    expect(useWidgetCenterStore.getState().config.behavior.ecoMode).toBe(true);
    expect(useWidgetCenterStore.getState().config.behavior.reducedRefreshActivity).toBe(true);
    expect(useWidgetCenterStore.getState().config.behavior.lockPosition).toBe(true);

    await store.updateWidgetPosition('clock-date', 40, 48, { persist: true, snap: false });
    const moved = useWidgetCenterStore
      .getState()
      .config.activeWidgets.find((w) => w.id === 'clock-date');
    expect(moved?.x).toBe(40);
    expect(moved?.y).toBe(48);

    await store.restoreDefaultPositions();
    const restored = useWidgetCenterStore
      .getState()
      .config.activeWidgets.find((w) => w.id === 'clock-date');
    expect(restored?.x).toBe(4);
    expect(restored?.y).toBe(6);
    expect(useWidgetCenterStore.getState().config.behavior.ecoMode).toBe(true);
  });

  it('manages built-in and custom layout profiles', async () => {
    const store = useWidgetCenterStore.getState();

    expect(useWidgetCenterStore.getState().config.layouts.map((l) => l.name)).toEqual([
      'Minimal Workspace',
      'Productivity Workspace',
      'Monitoring Workspace',
      'Entertainment Workspace',
    ]);

    await store.applyLayout('minimal-workspace');
    expect(useWidgetCenterStore.getState().config.activeLayoutId).toBe('minimal-workspace');
    expect(
      useWidgetCenterStore.getState().config.activeWidgets.map((w) => w.id),
    ).toEqual(['clock-date', 'orbit-singularity']);

    const created = await store.saveLayoutAsNew('Focus Desk');
    expect(created).not.toBeNull();
    expect(created?.builtIn).toBe(false);
    expect(useWidgetCenterStore.getState().config.activeLayoutId).toBe(created?.id);

    const renamed = await store.renameLayout(created!.id, 'Deep Focus Desk');
    expect(renamed).toBe(true);
    expect(
      useWidgetCenterStore
        .getState()
        .config.layouts.find((l) => l.id === created!.id)?.name,
    ).toBe('Deep Focus Desk');

    // Built-in profiles cannot be renamed or deleted.
    expect(await store.renameLayout('minimal-workspace', 'Hacked')).toBe(false);
    expect(await store.deleteLayout('minimal-workspace')).toBe(false);

    const dup = await store.duplicateLayout('monitoring-workspace');
    expect(dup).not.toBeNull();
    expect(dup?.builtIn).toBe(false);

    expect(await store.deleteLayout(created!.id)).toBe(true);
    expect(
      useWidgetCenterStore
        .getState()
        .config.layouts.find((l) => l.id === created!.id),
    ).toBeUndefined();
  });

  it('supports arrange overlay interactions, snapping, and OrbitBarExpanded store sync', async () => {
    const store = useWidgetCenterStore.getState();

    // Snapping aligns near grid edge targets.
    expect(snapWidgetCoords(3.1, 7.2, true)).toEqual({ x: 4, y: 6 });
    expect(snapWidgetCoords(3.1, 7.2, false)).toEqual({ x: 3.1, y: 7.2 });

    store.openArrangeOverlay();
    expect(useWidgetCenterStore.getState().arrangeOverlayOpen).toBe(true);

    await store.bringWidgetToFront('focus-timer');
    expect(useWidgetCenterStore.getState().config.activeWidgets[0].id).toBe('focus-timer');

    await store.toggleShowWidgets();
    expect(useWidgetCenterStore.getState().config.behavior.showWidgets).toBe(false);

    store.setActiveSubTab('active');
    expect(useWidgetCenterStore.getState().activeSubTab).toBe('active');

    store.closeArrangeOverlay();
    expect(useWidgetCenterStore.getState().arrangeOverlayOpen).toBe(false);
  });

  it('validates invalid payloads in the in-memory adapter', async () => {
    const client = createInMemoryWidgetCenterClient();

    const badOpacity = createDefaultWidgetCenterConfig();
    badOpacity.appearance.opacity = 150;
    await expect(client.updateSettings(badOpacity)).rejects.toThrow();

    const badRadius = createDefaultWidgetCenterConfig();
    badRadius.appearance.borderRadius = 40;
    await expect(client.updateSettings(badRadius)).rejects.toThrow();

    const badHex = createDefaultWidgetCenterConfig();
    badHex.appearance.accentColor = 'zzz';
    await expect(client.updateSettings(badHex)).rejects.toThrow();

    const dup = createDefaultWidgetCenterConfig();
    dup.activeWidgets.push({
      id: 'clock-date',
      visible: true,
      size: 'small',
      x: 5,
      y: 5,
      customStyle: null,
    });
    await expect(client.updateSettings(dup)).rejects.toThrow();

    const longName = createDefaultWidgetCenterConfig();
    longName.layouts.push({
      id: 'long',
      name: 'X'.repeat(60),
      builtIn: false,
      slots: [],
    });
    await expect(client.updateSettings(longName)).rejects.toThrow();
  });
});
