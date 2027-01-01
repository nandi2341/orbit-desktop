import { create } from 'zustand';
import {
  loadSystemPrefs,
  pruneHistoryBuffer,
  saveSystemPrefs,
} from '../features/system/systemHelpers.ts';
import {
  createSampleSystemSimulator,
  type SampleSystemSimulator,
} from '../services/in-memory/systemAdapter.ts';
import { getServices } from '../services/registry.ts';
import { isTauriRuntime } from '../services/sqlite/ipc.ts';
import type {
  HardwareInfo,
  MetricSample,
  RefreshIntervalMs,
  RunningApplication,
  SampleProfile,
  SystemDataSource,
  SystemMetricKey,
  SystemRangeKey,
  SystemSnapshot,
  SystemTabId,
} from '../types/system.ts';

export type SystemPollingConsumer = 'system-view' | 'orbit-bar';

const ORBIT_BAR_MIN_POLL_MS = 5000;

let pollTimer: ReturnType<typeof setInterval> | null = null;
let sampleSimulator: SampleSystemSimulator = createSampleSystemSimulator({ profile: 'typical' });
let activeRequestId = 0;

function stopPollingTimer() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function getDefaultDataSource(): SystemDataSource {
  return isTauriRuntime() ? 'live' : 'sample';
}

export interface SystemStoreState {
  // UI navigation
  activeTab: SystemTabId;
  selectedMetric: SystemMetricKey;
  selectedRange: SystemRangeKey;

  // Lightweight preferences persisted in localStorage
  autoRefresh: boolean;
  refreshIntervalMs: RefreshIntervalMs;
  dataSource: SystemDataSource;
  sampleProfile: SampleProfile;
  paused: boolean;

  // Polling consumers (prevents background polling when nothing subscribes)
  viewActive: boolean;
  orbitBarActive: boolean;
  isPolling: boolean;

  // Data state
  snapshot: SystemSnapshot | null;
  hardware: HardwareInfo | null;
  applications: RunningApplication[];
  history: MetricSample[];
  lastUpdatedAt: string | null;

  // Async flags
  loading: boolean;
  loadingHardware: boolean;
  loadingApps: boolean;
  error: string | null;

  // Actions
  setActiveTab: (tab: SystemTabId) => void;
  setSelectedMetric: (metric: SystemMetricKey) => void;
  setSelectedRange: (range: SystemRangeKey) => void;
  setConsumerActive: (consumer: SystemPollingConsumer, active: boolean) => void;
  togglePause: () => void;
  setPaused: (paused: boolean) => void;
  setAutoRefresh: (enabled: boolean) => void;
  setRefreshIntervalMs: (intervalMs: RefreshIntervalMs) => void;
  setDataSource: (source: SystemDataSource) => void;
  setSampleProfile: (profile: SampleProfile) => void;
  refreshNow: (options?: { includeHardware?: boolean; includeApps?: boolean }) => Promise<void>;
  loadHardware: (force?: boolean) => Promise<void>;
  loadApplications: () => Promise<void>;
  clearError: () => void;
  resetStore: () => void;
}

function persistPrefsFromState(state: SystemStoreState) {
  saveSystemPrefs({
    autoRefresh: state.autoRefresh,
    refreshIntervalMs: state.refreshIntervalMs,
    dataSource: state.dataSource,
    sampleProfile: state.sampleProfile,
  });
}

function getActiveClient(dataSource: SystemDataSource, profile: SampleProfile) {
  if (dataSource === 'sample') {
    sampleSimulator.setProfile(profile);
    return sampleSimulator;
  }
  return getServices().system;
}

function buildSeededSampleHistory(profile: SampleProfile, intervalMs: RefreshIntervalMs): MetricSample[] {
  sampleSimulator.setProfile(profile);
  const nowMs = Date.now();
  const stepMs = Math.min(intervalMs, 3000);
  return sampleSimulator.stepBackHistory(22, stepMs, nowMs);
}

const initialSource = getDefaultDataSource();
const initialPrefs = loadSystemPrefs(initialSource);
sampleSimulator.setProfile(initialPrefs.sampleProfile);

export const useSystemStore = create<SystemStoreState>((set, get) => {
  function syncPollingSchedule() {
    stopPollingTimer();
    const state = get();
    const hasConsumer = state.viewActive || state.orbitBarActive;
    const shouldPoll = hasConsumer && state.autoRefresh && !state.paused;

    if (!shouldPoll) {
      if (state.isPolling) {
        set({ isPolling: false });
      }
      return;
    }

    const intervalMs = state.viewActive
      ? state.refreshIntervalMs
      : Math.max(state.refreshIntervalMs, ORBIT_BAR_MIN_POLL_MS);

    set({ isPolling: true });
    pollTimer = setInterval(() => {
      const latest = get();
      if ((!latest.viewActive && !latest.orbitBarActive) || latest.paused || !latest.autoRefresh) {
        stopPollingTimer();
        set({ isPolling: false });
        return;
      }
      const includeApps = latest.viewActive && latest.activeTab === 'applications';
      void latest.refreshNow({ includeApps, includeHardware: false });
    }, intervalMs);
  }

  return {
    activeTab: 'overview',
    selectedMetric: 'cpu',
    selectedRange: '1m',

    autoRefresh: initialPrefs.autoRefresh,
    refreshIntervalMs: initialPrefs.refreshIntervalMs,
    dataSource: initialPrefs.dataSource,
    sampleProfile: initialPrefs.sampleProfile,
    paused: false,

    viewActive: false,
    orbitBarActive: false,
    isPolling: false,

    snapshot: null,
    hardware: null,
    applications: [],
    history: [],
    lastUpdatedAt: null,

    loading: false,
    loadingHardware: false,
    loadingApps: false,
    error: null,

    setActiveTab: (tab) => {
      set({ activeTab: tab });
      const state = get();
      if (tab === 'hardware' && !state.hardware) {
        void state.loadHardware();
      }
      if (tab === 'applications') {
        void state.loadApplications();
      }
    },

    setSelectedMetric: (metric) => set({ selectedMetric: metric }),

    setSelectedRange: (range) => set({ selectedRange: range }),

    setConsumerActive: (consumer, active) => {
      const patch =
        consumer === 'system-view' ? { viewActive: active } : { orbitBarActive: active };
      const current = get();
      const prevValue = consumer === 'system-view' ? current.viewActive : current.orbitBarActive;
      if (prevValue === active) return;

      set(patch);
      const next = get();
      syncPollingSchedule();

      if (active && !next.paused) {
        if (consumer === 'system-view') {
          void next.refreshNow({
            includeHardware: !next.hardware,
            includeApps: next.activeTab === 'applications',
          });
        } else if (!next.snapshot) {
          void next.refreshNow({ includeHardware: false, includeApps: false });
        }
      }
    },

    togglePause: () => {
      const nextPaused = !get().paused;
      set({ paused: nextPaused });
      syncPollingSchedule();
    },

    setPaused: (paused) => {
      set({ paused });
      syncPollingSchedule();
    },

    setAutoRefresh: (enabled) => {
      set({ autoRefresh: enabled });
      persistPrefsFromState(get());
      syncPollingSchedule();
    },

    setRefreshIntervalMs: (intervalMs) => {
      set({ refreshIntervalMs: intervalMs });
      persistPrefsFromState(get());
      syncPollingSchedule();
    },

    setDataSource: (source) => {
      if (get().dataSource === source) return;
      activeRequestId += 1;
      const profile = get().sampleProfile;
      const intervalMs = get().refreshIntervalMs;
      set({
        dataSource: source,
        history: source === 'sample' ? buildSeededSampleHistory(profile, intervalMs) : [],
        snapshot: null,
        hardware: null,
        applications: [],
        error: null,
      });
      persistPrefsFromState(get());
      const state = get();
      if (state.viewActive || state.orbitBarActive) {
        void state.refreshNow({
          includeHardware: state.viewActive,
          includeApps: state.viewActive && state.activeTab === 'applications',
        });
      }
      syncPollingSchedule();
    },

    setSampleProfile: (profile) => {
      if (get().sampleProfile === profile) return;
      sampleSimulator.setProfile(profile);
      set({ sampleProfile: profile, error: null });
      persistPrefsFromState(get());
      const state = get();
      if (state.dataSource === 'sample') {
        set({
          history: buildSeededSampleHistory(profile, state.refreshIntervalMs),
        });
        if (state.viewActive || state.orbitBarActive) {
          void state.refreshNow({
            includeApps: state.viewActive && state.activeTab === 'applications',
          });
        }
      }
    },

    refreshNow: async (options = {}) => {
      const requestId = ++activeRequestId;
      const { dataSource, sampleProfile, history, refreshIntervalMs } = get();
      const client = getActiveClient(dataSource, sampleProfile);
      const hadSnapshot = get().snapshot !== null;
      if (!hadSnapshot) {
        set({ loading: true, error: null });
      }

      try {
        const snapshot = await client.getSnapshot();
        if (requestId !== activeRequestId) return;

        const nowMs = Date.now();
        const baseHistory =
          history.length === 0 && dataSource === 'sample'
            ? buildSeededSampleHistory(sampleProfile, refreshIntervalMs)
            : history;

        const nextSample: MetricSample = {
          timestampMs: nowMs,
          cpu: snapshot.cpu.usagePercent,
          memory: snapshot.memory.usagePercent,
          gpu: snapshot.gpu.available ? snapshot.gpu.usagePercent : null,
          disk: snapshot.storage.usagePercent,
        };

        set({
          snapshot,
          history: pruneHistoryBuffer([...baseHistory, nextSample], nowMs),
          lastUpdatedAt: snapshot.sampledAt || new Date(nowMs).toISOString(),
          loading: false,
          error: null,
        });

        if (options.includeHardware) {
          void get().loadHardware(true);
        }
        if (options.includeApps) {
          void get().loadApplications();
        }
      } catch (err) {
        if (requestId !== activeRequestId) return;
        const message =
          err instanceof Error ? err.message : 'Unable to read system monitoring data.';
        set({ loading: false, error: message });
      }
    },

    loadHardware: async (force = false) => {
      const state = get();
      if (!force && state.hardware) return;
      const { dataSource, sampleProfile } = state;
      const client = getActiveClient(dataSource, sampleProfile);
      set({ loadingHardware: true, error: null });
      try {
        const hardware = await client.getHardwareInfo();
        if (get().dataSource !== dataSource) return;
        set({ hardware, loadingHardware: false, lastUpdatedAt: hardware.sampledAt || get().lastUpdatedAt });
      } catch (err) {
        if (get().dataSource !== dataSource) return;
        const message =
          err instanceof Error ? err.message : 'Unable to read hardware information.';
        set({ loadingHardware: false, error: message });
      }
    },

    loadApplications: async () => {
      const { dataSource, sampleProfile } = get();
      const client = getActiveClient(dataSource, sampleProfile);
      set({ loadingApps: true, error: null });
      try {
        const applications = await client.listRunningApplications();
        if (get().dataSource !== dataSource) return;
        set({ applications, loadingApps: false });
      } catch (err) {
        if (get().dataSource !== dataSource) return;
        const message =
          err instanceof Error ? err.message : 'Unable to list running applications.';
        set({ loadingApps: false, error: message });
      }
    },

    clearError: () => set({ error: null }),

    resetStore: () => {
      stopPollingTimer();
      activeRequestId += 1;
      sampleSimulator = createSampleSystemSimulator({ profile: 'typical' });
      const source = getDefaultDataSource();
      set({
        activeTab: 'overview',
        selectedMetric: 'cpu',
        selectedRange: '1m',
        autoRefresh: true,
        refreshIntervalMs: 3000,
        dataSource: source,
        sampleProfile: 'typical',
        paused: false,
        viewActive: false,
        orbitBarActive: false,
        isPolling: false,
        snapshot: null,
        hardware: null,
        applications: [],
        history: [],
        lastUpdatedAt: null,
        loading: false,
        loadingHardware: false,
        loadingApps: false,
        error: null,
      });
    },
  };
});
