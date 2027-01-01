import type {
  AppSortKey,
  HardwareInfo,
  HealthStatus,
  MetricSample,
  MetricSummary,
  RefreshIntervalMs,
  RunningApplication,
  SampleProfile,
  SortDirection,
  SystemDataSource,
  SystemMetricKey,
  SystemMonitorPrefs,
  SystemRangeKey,
} from '../../types/system.ts';

export const SYSTEM_PREFS_STORAGE_KEY = 'orbit.system.prefs';
export const MAX_HISTORY_SAMPLES = 2000;
export const MAX_HISTORY_AGE_MS = 31 * 60 * 1000;

export const SYSTEM_RANGE_OPTIONS: readonly {
  id: SystemRangeKey;
  label: string;
  caption: string;
  durationMs: number;
  ticks: readonly string[];
}[] = [
  {
    id: '1m',
    label: '1m',
    caption: 'Last 1 min',
    durationMs: 60_000,
    ticks: ['60s', '50s', '40s', '30s', '20s', '10s', 'Now'],
  },
  {
    id: '5m',
    label: '5m',
    caption: 'Last 5 min',
    durationMs: 300_000,
    ticks: ['5m', '4m', '3m', '2m', '1m', 'Now'],
  },
  {
    id: '15m',
    label: '15m',
    caption: 'Last 15 min',
    durationMs: 900_000,
    ticks: ['15m', '12m', '9m', '6m', '3m', 'Now'],
  },
  {
    id: '30m',
    label: '30m',
    caption: 'Last 30 min',
    durationMs: 1_800_000,
    ticks: ['30m', '24m', '18m', '12m', '6m', 'Now'],
  },
];

export const SYSTEM_METRIC_META: Record<
  SystemMetricKey,
  {
    label: string;
    healthLabel: string;
    strokeVar: string;
    textClass: string;
    dotClass: string;
    barClass: string;
    softBgClass: string;
    borderClass: string;
  }
> = {
  cpu: {
    label: 'CPU',
    healthLabel: 'CPU utilization',
    strokeVar: 'var(--color-accent)',
    textClass: 'text-accent',
    dotClass: 'bg-accent',
    barClass: 'bg-accent',
    softBgClass: 'bg-accent-soft',
    borderClass: 'border-accent-border',
  },
  memory: {
    label: 'Memory',
    healthLabel: 'Memory pressure',
    strokeVar: 'var(--color-accent-secondary)',
    textClass: 'text-accent-secondary',
    dotClass: 'bg-accent-secondary',
    barClass: 'bg-accent-secondary',
    softBgClass: 'bg-accent-secondary-soft',
    borderClass: 'border-accent-secondary-border',
  },
  gpu: {
    label: 'GPU',
    healthLabel: 'GPU utilization',
    strokeVar: 'var(--color-status-info)',
    textClass: 'text-info',
    dotClass: 'bg-info',
    barClass: 'bg-info',
    softBgClass: 'bg-info-soft',
    borderClass: 'border-info-border',
  },
  disk: {
    label: 'Disk',
    healthLabel: 'Storage capacity',
    strokeVar: 'var(--color-status-ready)',
    textClass: 'text-ready',
    dotClass: 'bg-ready',
    barClass: 'bg-ready',
    softBgClass: 'bg-ready-soft',
    borderClass: 'border-ready-border',
  },
};

export const REFRESH_INTERVAL_OPTIONS: readonly {
  value: RefreshIntervalMs;
  label: string;
}[] = [
  { value: 1000, label: '1s' },
  { value: 3000, label: '3s' },
  { value: 5000, label: '5s' },
  { value: 10000, label: '10s' },
];

export const SAMPLE_PROFILE_OPTIONS: readonly {
  value: SampleProfile;
  label: string;
}[] = [
  { value: 'typical', label: 'Typical usage' },
  { value: 'high', label: 'High load' },
  { value: 'idle', label: 'Idle' },
];

export function getRangeMeta(range: SystemRangeKey) {
  return SYSTEM_RANGE_OPTIONS.find((item) => item.id === range) ?? SYSTEM_RANGE_OPTIONS[0];
}

export function roundPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return `${Math.round(Math.max(0, Math.min(100, value)))}%`;
}

export function formatPercentPrecise(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'N/A';
  }
  return `${roundPercent(value).toFixed(1)}%`;
}

export function formatGb(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unavailable';
  }
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 100) return `${Math.round(gb)} GB`;
  if (gb >= 10) return `${gb.toFixed(1)} GB`;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${(gb * 1024).toFixed(0)} MB`;
}

export function formatMb(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = Math.round(bytes / (1024 * 1024));
  return `${mb.toLocaleString('en-US')} MB`;
}

export function formatUptime(uptimeSecs: number): string {
  if (!Number.isFinite(uptimeSecs) || uptimeSecs <= 0) return '0m';
  const totalMinutes = Math.floor(uptimeSecs / 60);
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatLastUpdated(isoOrMs: string | number | null): string {
  if (isoOrMs === null || isoOrMs === '') return 'Not updated yet';
  const date = typeof isoOrMs === 'number' ? new Date(isoOrMs) : new Date(isoOrMs);
  if (Number.isNaN(date.getTime())) return 'Not updated yet';
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = String(date.getSeconds()).padStart(2, '0');
  return `${hours}:${minutes}:${seconds}`;
}

export function getHealthBadgeMeta(status: HealthStatus | null): {
  label: string;
  toneClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'normal':
      return {
        label: 'Normal',
        toneClass: 'border-ready-border bg-ready-soft text-ready',
        dotClass: 'bg-ready',
      };
    case 'elevated':
      return {
        label: 'Elevated',
        toneClass: 'border-warning-border bg-warning-soft text-warning',
        dotClass: 'bg-warning',
      };
    case 'high':
      return {
        label: 'High',
        toneClass: 'border-danger-border bg-danger-soft text-danger',
        dotClass: 'bg-danger',
      };
    default:
      return {
        label: 'Unavailable',
        toneClass: 'border-border-subtle bg-surface-elevated text-text-muted',
        dotClass: 'bg-text-muted',
      };
  }
}

export function filterHistoryByRange(
  history: readonly MetricSample[],
  range: SystemRangeKey,
  nowMs?: number,
): MetricSample[] {
  if (history.length === 0) return [];
  const durationMs = getRangeMeta(range).durationMs;
  const referenceMs = nowMs ?? history[history.length - 1].timestampMs;
  const cutoff = referenceMs - durationMs;
  return history.filter((sample) => sample.timestampMs >= cutoff && sample.timestampMs <= referenceMs + 1000);
}

export function computeMetricSummary(
  history: readonly MetricSample[],
  metric: SystemMetricKey,
  range: SystemRangeKey,
  nowMs?: number,
): MetricSummary {
  const windowed = filterHistoryByRange(history, range, nowMs);
  const values: number[] = [];
  for (const sample of windowed) {
    const val = sample[metric];
    if (val !== null && Number.isFinite(val)) {
      values.push(val);
    }
  }
  if (values.length === 0) {
    return { current: null, average: null, peak: null };
  }
  let sum = 0;
  let peak = values[0];
  for (const v of values) {
    sum += v;
    if (v > peak) peak = v;
  }
  return {
    current: roundPercent(values[values.length - 1]),
    average: roundPercent(sum / values.length),
    peak: roundPercent(peak),
  };
}

export function pruneHistoryBuffer(
  history: readonly MetricSample[],
  nowMs: number,
): MetricSample[] {
  const cutoff = nowMs - MAX_HISTORY_AGE_MS;
  const filtered = history.filter((sample) => sample.timestampMs >= cutoff);
  if (filtered.length <= MAX_HISTORY_SAMPLES) {
    return filtered;
  }
  return filtered.slice(filtered.length - MAX_HISTORY_SAMPLES);
}

export function formatHardwareInfoForClipboard(info: HardwareInfo): string {
  const cores = info.processor.cores !== null ? String(info.processor.cores) : 'Unavailable';
  const baseFreq =
    info.processor.baseFrequencyGhz !== null
      ? `${info.processor.baseFrequencyGhz.toFixed(2)} GHz`
      : 'Unavailable';
  const memType = info.memory.memoryType ?? 'Unavailable';
  const memSpeed = info.memory.speedMts !== null ? `${info.memory.speedMts} MT/s` : 'Unavailable';
  const memSlots = info.memory.slotsUsed ?? 'Unavailable';

  const gpuModel = info.graphics.model ?? 'Unavailable';
  const gpuVendor = info.graphics.manufacturer ?? 'Unavailable';
  const gpuDedicated =
    info.graphics.dedicatedMemoryBytes && info.graphics.dedicatedMemoryBytes > 0
      ? formatGb(info.graphics.dedicatedMemoryBytes)
      : 'Unavailable';
  const gpuShared =
    info.graphics.sharedMemoryBytes && info.graphics.sharedMemoryBytes > 0
      ? formatGb(info.graphics.sharedMemoryBytes)
      : 'Unavailable';

  return [
    'ORBIT Hardware Information',
    '',
    'Processor',
    `  Model: ${info.processor.model}`,
    `  Manufacturer: ${info.processor.manufacturer}`,
    `  Cores: ${cores}`,
    `  Threads: ${info.processor.threads}`,
    `  Base frequency: ${baseFreq}`,
    '',
    'Memory',
    `  Installed RAM: ${formatGb(info.memory.installedRamBytes)}`,
    `  Type: ${memType}`,
    `  Speed: ${memSpeed}`,
    `  Slots used: ${memSlots}`,
    '',
    'Graphics',
    `  Model: ${gpuModel}`,
    `  Manufacturer: ${gpuVendor}`,
    `  Dedicated memory: ${gpuDedicated}`,
    `  Shared memory: ${gpuShared}`,
    '',
    'Operating system',
    `  Edition: ${info.operatingSystem.edition}`,
    `  Version: ${info.operatingSystem.version ?? 'Unavailable'}`,
    `  Architecture: ${info.operatingSystem.architecture}`,
    `  OS build: ${info.operatingSystem.osBuild ?? 'Unavailable'}`,
  ].join('\n');
}

export function filterAndSortApplications(
  apps: readonly RunningApplication[],
  query: string,
  sortKey: AppSortKey,
  direction: SortDirection,
): RunningApplication[] {
  const normalized = query.trim().toLowerCase();
  const filtered = normalized
    ? apps.filter(
        (app) =>
          app.appName.toLowerCase().includes(normalized) ||
          app.processName.toLowerCase().includes(normalized),
      )
    : [...apps];

  const sign = direction === 'asc' ? 1 : -1;
  return filtered.sort((a, b) => {
    let cmp = 0;
    switch (sortKey) {
      case 'appName':
        cmp = a.appName.localeCompare(b.appName, 'en', { sensitivity: 'base' });
        break;
      case 'processName':
        cmp = a.processName.localeCompare(b.processName, 'en', { sensitivity: 'base' });
        break;
      case 'cpuPercent':
        cmp = a.cpuPercent - b.cpuPercent;
        break;
      case 'memoryBytes':
        cmp = a.memoryBytes - b.memoryBytes;
        break;
      case 'status':
        cmp = a.status.localeCompare(b.status, 'en');
        break;
    }
    if (cmp !== 0) return cmp * sign;
    return a.appName.localeCompare(b.appName, 'en', { sensitivity: 'base' });
  });
}

function isValidInterval(value: unknown): value is RefreshIntervalMs {
  return value === 1000 || value === 3000 || value === 5000 || value === 10000;
}

function isValidProfile(value: unknown): value is SampleProfile {
  return value === 'typical' || value === 'high' || value === 'idle';
}

function isValidSource(value: unknown): value is SystemDataSource {
  return value === 'live' || value === 'sample';
}

export function createDefaultSystemPrefs(defaultSource: SystemDataSource): SystemMonitorPrefs {
  return {
    autoRefresh: true,
    refreshIntervalMs: 3000,
    dataSource: defaultSource,
    sampleProfile: 'typical',
  };
}

export function loadSystemPrefs(defaultSource: SystemDataSource): SystemMonitorPrefs {
  const defaults = createDefaultSystemPrefs(defaultSource);
  try {
    if (typeof localStorage === 'undefined') return defaults;
    const raw = localStorage.getItem(SYSTEM_PREFS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SystemMonitorPrefs>;
    return {
      autoRefresh: typeof parsed.autoRefresh === 'boolean' ? parsed.autoRefresh : defaults.autoRefresh,
      refreshIntervalMs: isValidInterval(parsed.refreshIntervalMs)
        ? parsed.refreshIntervalMs
        : defaults.refreshIntervalMs,
      dataSource: isValidSource(parsed.dataSource) ? parsed.dataSource : defaults.dataSource,
      sampleProfile: isValidProfile(parsed.sampleProfile)
        ? parsed.sampleProfile
        : defaults.sampleProfile,
    };
  } catch {
    return defaults;
  }
}

export function saveSystemPrefs(prefs: SystemMonitorPrefs): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SYSTEM_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
