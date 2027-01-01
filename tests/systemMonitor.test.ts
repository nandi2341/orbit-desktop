import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeMetricSummary,
  filterAndSortApplications,
  formatHardwareInfoForClipboard,
  formatLastUpdated,
  formatUptime,
} from '../src/features/system/systemHelpers.ts';
import { createInMemoryServiceRegistry, resetServices, setServices } from '../src/services/registry.ts';
import { useSystemStore } from '../src/stores/systemStore.ts';
import { useOrbitBarStore } from '../src/stores/orbitBarStore.ts';
import type { HardwareInfo, MetricSample, RunningApplication } from '../src/types/system.ts';

describe('System Monitor', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setServices(createInMemoryServiceRegistry());
    useSystemStore.getState().resetStore();
    useOrbitBarStore.getState().resetStore();
  });

  afterEach(() => {
    useSystemStore.getState().resetStore();
    useOrbitBarStore.getState().resetStore();
    resetServices();
    vi.useRealTimers();
  });

  it('switches across all 5 tabs and lazy-loads hardware and applications', async () => {
    const store = useSystemStore.getState();
    expect(store.activeTab).toBe('overview');

    store.setActiveTab('performance');
    expect(useSystemStore.getState().activeTab).toBe('performance');

    store.setActiveTab('hardware');
    expect(useSystemStore.getState().activeTab).toBe('hardware');
    await vi.waitFor(() => {
      expect(useSystemStore.getState().hardware).not.toBeNull();
    });

    store.setActiveTab('storage');
    expect(useSystemStore.getState().activeTab).toBe('storage');

    store.setActiveTab('applications');
    expect(useSystemStore.getState().activeTab).toBe('applications');
    await vi.waitFor(() => {
      expect(useSystemStore.getState().applications.length).toBeGreaterThan(0);
    });
  });

  it('computes Current, Average, and Peak accurately for each time range', () => {
    const nowMs = 1_000_000;
    const samples: MetricSample[] = [
      { timestampMs: nowMs - 400_000, cpu: 90, memory: 80, gpu: 50, disk: 60 }, // outside 5m, inside 15m
      { timestampMs: nowMs - 120_000, cpu: 40, memory: 50, gpu: 20, disk: 60 }, // outside 1m, inside 5m
      { timestampMs: nowMs - 30_000, cpu: 20, memory: 40, gpu: 10, disk: 61 }, // inside 1m
      { timestampMs: nowMs - 10_000, cpu: 50, memory: 60, gpu: null, disk: 62 }, // inside 1m, null GPU
    ];

    const cpu1m = computeMetricSummary(samples, 'cpu', '1m', nowMs);
    expect(cpu1m).toEqual({ current: 50, average: 35, peak: 50 });

    const cpu5m = computeMetricSummary(samples, 'cpu', '5m', nowMs);
    expect(cpu5m).toEqual({ current: 50, average: 36.7, peak: 50 });

    const cpu15m = computeMetricSummary(samples, 'cpu', '15m', nowMs);
    expect(cpu15m).toEqual({ current: 50, average: 50, peak: 90 });

    const gpu1m = computeMetricSummary(samples, 'gpu', '1m', nowMs);
    expect(gpu1m).toEqual({ current: 10, average: 10, peak: 10 });

    const empty = computeMetricSummary([], 'cpu', '1m', nowMs);
    expect(empty).toEqual({ current: null, average: null, peak: null });
  });

  it('supports Pause/Resume, Refresh interval changes, and Sample profile switching', async () => {
    const store = useSystemStore.getState();
    store.setConsumerActive('system-view', true);
    await vi.waitFor(() => {
      expect(useSystemStore.getState().snapshot).not.toBeNull();
    });

    expect(useSystemStore.getState().isPolling).toBe(true);
    const countAfterStart = useSystemStore.getState().history.length;

    // Pause stops polling completely.
    useSystemStore.getState().togglePause();
    expect(useSystemStore.getState().paused).toBe(true);
    expect(useSystemStore.getState().isPolling).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(useSystemStore.getState().history.length).toBe(countAfterStart);

    // Resume + set 1s interval polls every second.
    useSystemStore.getState().setRefreshIntervalMs(1000);
    useSystemStore.getState().togglePause();
    expect(useSystemStore.getState().paused).toBe(false);
    expect(useSystemStore.getState().isPolling).toBe(true);

    await vi.advanceTimersByTimeAsync(1100);
    await vi.waitFor(() => {
      expect(useSystemStore.getState().history.length).toBeGreaterThan(countAfterStart);
    });

    // Switching sample profile shifts typical -> high load readings.
    useSystemStore.getState().setSampleProfile('high');
    await vi.waitFor(() => {
      const cpu = useSystemStore.getState().snapshot?.cpu.usagePercent ?? 0;
      expect(cpu).toBeGreaterThanOrEqual(55);
    });
  });

  it('stops polling automatically when neither System view nor Orbit Bar System Status is active', async () => {
    const store = useSystemStore.getState();
    store.setConsumerActive('system-view', true);
    await vi.waitFor(() => {
      expect(useSystemStore.getState().snapshot).not.toBeNull();
    });
    expect(useSystemStore.getState().isPolling).toBe(true);

    // Leaving #/system without Orbit Bar System Status enabled halts all polling.
    store.setConsumerActive('system-view', false);
    expect(useSystemStore.getState().isPolling).toBe(false);

    const historyCount = useSystemStore.getState().history.length;
    await vi.advanceTimersByTimeAsync(15_000);
    expect(useSystemStore.getState().history.length).toBe(historyCount);

    // Enabling Orbit Bar System Status resumes lightweight polling.
    store.setConsumerActive('orbit-bar', true);
    expect(useSystemStore.getState().isPolling).toBe(true);

    // Disabling Orbit Bar System Status halts polling again.
    store.setConsumerActive('orbit-bar', false);
    expect(useSystemStore.getState().isPolling).toBe(false);
  });

  it('filters and sorts Running Applications cleanly', () => {
    const apps: RunningApplication[] = [
      {
        appName: 'Google Chrome',
        processName: 'chrome.exe',
        processCount: 10,
        cpuPercent: 10.4,
        memoryBytes: 1_500_000_000,
        status: 'Running',
      },
      {
        appName: 'Settings',
        processName: 'SystemSettings.exe',
        processCount: 1,
        cpuPercent: 0.0,
        memoryBytes: 48_000_000,
        status: 'Suspended',
      },
      {
        appName: 'Visual Studio Code',
        processName: 'Code.exe',
        processCount: 6,
        cpuPercent: 4.0,
        memoryBytes: 750_000_000,
        status: 'Running',
      },
    ];

    expect(filterAndSortApplications(apps, 'code', 'cpuPercent', 'desc').map((a) => a.appName)).toEqual([
      'Visual Studio Code',
    ]);
    expect(filterAndSortApplications(apps, 'systemsettings', 'cpuPercent', 'desc').map((a) => a.appName)).toEqual([
      'Settings',
    ]);
    expect(filterAndSortApplications(apps, '', 'memoryBytes', 'desc').map((a) => a.appName)).toEqual([
      'Google Chrome',
      'Visual Studio Code',
      'Settings',
    ]);
    expect(filterAndSortApplications(apps, '', 'appName', 'asc').map((a) => a.appName)).toEqual([
      'Google Chrome',
      'Settings',
      'Visual Studio Code',
    ]);
    expect(filterAndSortApplications(apps, '', 'status', 'desc').map((a) => a.status)).toEqual([
      'Suspended',
      'Running',
      'Running',
    ]);
  });

  it('formats Hardware Copy information text with honest Unavailable fallbacks', () => {
    const hw: HardwareInfo = {
      processor: {
        model: 'Intel Core i5-6440HQ',
        manufacturer: 'Intel',
        cores: 4,
        threads: 4,
        baseFrequencyGhz: 2.6,
      },
      memory: {
        installedRamBytes: 8 * 1024 * 1024 * 1024,
        memoryType: null,
        speedMts: null,
        slotsUsed: null,
      },
      graphics: {
        available: false,
        model: null,
        manufacturer: null,
        dedicatedMemoryBytes: null,
        sharedMemoryBytes: null,
      },
      operatingSystem: {
        edition: 'Windows 10 Pro',
        version: '22H2',
        architecture: '64-bit (x64)',
        osBuild: '19045.5487',
      },
      sampledAt: '2027-01-01T10:00:00.000Z',
    };

    const text = formatHardwareInfoForClipboard(hw);
    expect(text).toContain('ORBIT Hardware Information');
    expect(text).toContain('Model: Intel Core i5-6440HQ');
    expect(text).toContain('Base frequency: 2.60 GHz');
    expect(text).toContain('Type: Unavailable');
    expect(text).toContain('Model: Unavailable');
    expect(text).toContain('Architecture: 64-bit (x64)');
    expect(text).not.toContain('—');

    expect(formatUptime(2 * 86_400 + 4 * 3_600 + 18 * 60)).toBe('2d 4h 18m');
    expect(formatLastUpdated('invalid')).toBe('Not updated yet');
  });

  it('switches cleanly between Sample data and Live data client', async () => {
    const liveSnapshotSpy = vi.fn(async () => ({
      cpu: {
        usagePercent: 33.3,
        model: 'Mock Live CPU',
        manufacturer: 'Intel',
        cores: 4,
        threads: 4,
        frequencyGhz: 2.9,
      },
      memory: {
        usedBytes: 4 * 1024 * 1024 * 1024,
        totalBytes: 8 * 1024 * 1024 * 1024,
        availableBytes: 4 * 1024 * 1024 * 1024,
        usagePercent: 50,
      },
      gpu: {
        available: false,
        usagePercent: null,
        model: null,
        manufacturer: null,
        dedicatedBytes: null,
        usedDedicatedBytes: null,
        sharedBytes: null,
      },
      storage: {
        usedBytes: 100 * 1024 * 1024 * 1024,
        totalBytes: 256 * 1024 * 1024 * 1024,
        availableBytes: 156 * 1024 * 1024 * 1024,
        usagePercent: 39.1,
        volumes: [],
      },
      health: {
        cpu: 'normal' as const,
        memory: 'normal' as const,
        gpu: null,
        storage: 'normal' as const,
      },
      uptimeSecs: 3600,
      sampledAt: '2027-01-01T10:00:00.000Z',
    }));

    const reg = createInMemoryServiceRegistry();
    setServices({
      ...reg,
      system: {
        ...reg.system,
        getSnapshot: liveSnapshotSpy,
      },
    });

    const store = useSystemStore.getState();
    store.setConsumerActive('system-view', true);
    store.setDataSource('live');

    await vi.waitFor(() => {
      expect(liveSnapshotSpy).toHaveBeenCalled();
      expect(useSystemStore.getState().snapshot?.cpu.model).toBe('Mock Live CPU');
    });
    expect(useSystemStore.getState().snapshot?.gpu.available).toBe(false);
    expect(useSystemStore.getState().snapshot?.gpu.usagePercent).toBeNull();
  });
});
