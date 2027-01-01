export type SystemTabId =
  | 'overview'
  | 'performance'
  | 'hardware'
  | 'storage'
  | 'applications';

export type SystemMetricKey = 'cpu' | 'memory' | 'gpu' | 'disk';

export type SystemRangeKey = '1m' | '5m' | '15m' | '30m';

export type SystemDataSource = 'live' | 'sample';

export type SampleProfile = 'typical' | 'high' | 'idle';

export type RefreshIntervalMs = 1000 | 3000 | 5000 | 10000;

export type HealthStatus = 'normal' | 'elevated' | 'high';

export type AppStatus = 'Running' | 'Suspended';

export type AppSortKey = 'appName' | 'processName' | 'cpuPercent' | 'memoryBytes' | 'status';

export type SortDirection = 'asc' | 'desc';

export interface CpuSnapshot {
  usagePercent: number;
  model: string;
  manufacturer: string;
  cores: number | null;
  threads: number;
  frequencyGhz: number | null;
}

export interface MemorySnapshot {
  usedBytes: number;
  totalBytes: number;
  availableBytes: number;
  usagePercent: number;
}

export interface GpuSnapshot {
  available: boolean;
  usagePercent: number | null;
  model: string | null;
  manufacturer: string | null;
  dedicatedBytes: number | null;
  usedDedicatedBytes: number | null;
  sharedBytes: number | null;
}

export interface StorageVolume {
  name: string;
  mountPoint: string;
  fileSystem: string;
  usedBytes: number;
  totalBytes: number;
  availableBytes: number;
  usagePercent: number;
  diskKind: string;
}

export interface StorageSnapshot {
  usedBytes: number;
  totalBytes: number;
  availableBytes: number;
  usagePercent: number;
  volumes: StorageVolume[];
}

export interface SystemHealth {
  cpu: HealthStatus;
  memory: HealthStatus;
  gpu: HealthStatus | null;
  storage: HealthStatus;
}

export interface SystemSnapshot {
  cpu: CpuSnapshot;
  memory: MemorySnapshot;
  gpu: GpuSnapshot;
  storage: StorageSnapshot;
  health: SystemHealth;
  uptimeSecs: number;
  sampledAt: string;
}

export interface ProcessorHardwareInfo {
  model: string;
  manufacturer: string;
  cores: number | null;
  threads: number;
  baseFrequencyGhz: number | null;
}

export interface MemoryHardwareInfo {
  installedRamBytes: number;
  memoryType: string | null;
  speedMts: number | null;
  slotsUsed: string | null;
}

export interface GraphicsHardwareInfo {
  available: boolean;
  model: string | null;
  manufacturer: string | null;
  dedicatedMemoryBytes: number | null;
  sharedMemoryBytes: number | null;
}

export interface OsHardwareInfo {
  edition: string;
  version: string | null;
  architecture: string;
  osBuild: string | null;
}

export interface HardwareInfo {
  processor: ProcessorHardwareInfo;
  memory: MemoryHardwareInfo;
  graphics: GraphicsHardwareInfo;
  operatingSystem: OsHardwareInfo;
  sampledAt: string;
}

export interface RunningApplication {
  appName: string;
  processName: string;
  processCount: number;
  cpuPercent: number;
  memoryBytes: number;
  status: AppStatus;
}

export interface MetricSample {
  timestampMs: number;
  cpu: number;
  memory: number;
  gpu: number | null;
  disk: number;
}

export interface MetricSummary {
  current: number | null;
  average: number | null;
  peak: number | null;
}

export interface SystemMonitorPrefs {
  autoRefresh: boolean;
  refreshIntervalMs: RefreshIntervalMs;
  dataSource: SystemDataSource;
  sampleProfile: SampleProfile;
}
