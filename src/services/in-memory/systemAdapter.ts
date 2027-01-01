import type {
  HardwareInfo,
  HealthStatus,
  RunningApplication,
  SampleProfile,
  SystemSnapshot,
} from '../../types/system.ts';
import type { SystemClient } from '../systemClient.ts';
import { defaultClock, type InMemoryAdapterOptions } from './helpers.ts';

const GIB = 1024 * 1024 * 1024;
const MIB = 1024 * 1024;

function clampPercent(value: number): number {
  return Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
}

function classifyHealth(percent: number): HealthStatus {
  if (percent >= 85) return 'high';
  if (percent >= 65) return 'elevated';
  return 'normal';
}

function classifyStorageHealth(percent: number): HealthStatus {
  if (percent >= 90) return 'high';
  if (percent >= 75) return 'elevated';
  return 'normal';
}

interface ProfileBase {
  cpu: number;
  cpuAmp: number;
  cpuFreqBase: number;
  memRatio: number;
  gpu: number;
  gpuAmp: number;
  diskCUsedRatio: number;
  diskDUsedRatio: number;
  appCpuScale: number;
}

const PROFILE_CONFIG: Record<SampleProfile, ProfileBase> = {
  typical: {
    cpu: 28,
    cpuAmp: 12,
    cpuFreqBase: 3.18,
    memRatio: 0.54,
    gpu: 17,
    gpuAmp: 9,
    diskCUsedRatio: 0.61,
    diskDUsedRatio: 0.42,
    appCpuScale: 1,
  },
  high: {
    cpu: 76,
    cpuAmp: 14,
    cpuFreqBase: 4.15,
    memRatio: 0.86,
    gpu: 69,
    gpuAmp: 15,
    diskCUsedRatio: 0.79,
    diskDUsedRatio: 0.58,
    appCpuScale: 2.3,
  },
  idle: {
    cpu: 7,
    cpuAmp: 3.5,
    cpuFreqBase: 1.85,
    memRatio: 0.29,
    gpu: 4,
    gpuAmp: 2.5,
    diskCUsedRatio: 0.58,
    diskDUsedRatio: 0.41,
    appCpuScale: 0.35,
  },
};

const BASE_APPS: readonly Omit<RunningApplication, 'cpuPercent'>[] = [
  {
    appName: 'Google Chrome',
    processName: 'chrome.exe',
    processCount: 14,
    memoryBytes: 1542 * MIB,
    status: 'Running',
  },
  {
    appName: 'Figma',
    processName: 'Figma.exe',
    processCount: 5,
    memoryBytes: 864 * MIB,
    status: 'Running',
  },
  {
    appName: 'Visual Studio Code',
    processName: 'Code.exe',
    processCount: 8,
    memoryBytes: 735 * MIB,
    status: 'Running',
  },
  {
    appName: 'Spotify',
    processName: 'Spotify.exe',
    processCount: 4,
    memoryBytes: 312 * MIB,
    status: 'Running',
  },
  {
    appName: 'Discord',
    processName: 'Discord.exe',
    processCount: 6,
    memoryBytes: 428 * MIB,
    status: 'Running',
  },
  {
    appName: 'ORBIT',
    processName: 'ORBIT.exe',
    processCount: 2,
    memoryBytes: 168 * MIB,
    status: 'Running',
  },
  {
    appName: 'Windows Explorer',
    processName: 'explorer.exe',
    processCount: 1,
    memoryBytes: 134 * MIB,
    status: 'Running',
  },
  {
    appName: 'Settings',
    processName: 'SystemSettings.exe',
    processCount: 1,
    memoryBytes: 48 * MIB,
    status: 'Suspended',
  },
];

const BASE_APP_CPU: readonly number[] = [10.4, 6.5, 4.0, 1.8, 1.4, 1.1, 0.5, 0.0];

export interface InMemorySystemAdapterOptions extends InMemoryAdapterOptions {
  profile?: SampleProfile;
  uptimeStartSecs?: number;
}

export interface SampleSystemSimulator extends SystemClient {
  getProfile(): SampleProfile;
  setProfile(profile: SampleProfile): void;
  stepBackHistory(
    count: number,
    stepMs: number,
    endMs?: number,
  ): Array<{ timestampMs: number; cpu: number; memory: number; gpu: number; disk: number }>;
}

/**
 * Deterministic in-memory simulator for web preview, Vitest tests,
 * and manual `Sample data` mode inside ORBIT desktop.
 */
export function createSampleSystemSimulator(
  options: InMemorySystemAdapterOptions = {},
): SampleSystemSimulator {
  const now = options.now ?? defaultClock;
  let profile: SampleProfile = options.profile ?? 'typical';
  let tick = 0;
  const baseUptime = options.uptimeStartSecs ?? 2 * 86_400 + 4 * 3_600 + 18 * 60;

  function computeMetrics(t: number, activeProfile: SampleProfile) {
    const cfg = PROFILE_CONFIG[activeProfile];
    const wave1 = Math.sin(t * 0.65);
    const wave2 = Math.cos(t * 0.37);
    const spike = t % 9 === 0 ? 1 : 0;

    const cpu = clampPercent(cfg.cpu + wave1 * cfg.cpuAmp * 0.7 + wave2 * cfg.cpuAmp * 0.4 + spike * cfg.cpuAmp * 0.6);
    const memRatio = Math.max(0.12, Math.min(0.96, cfg.memRatio + wave2 * 0.025 + wave1 * 0.01));
    const memory = clampPercent(memRatio * 100);
    const gpu = clampPercent(cfg.gpu + Math.sin(t * 0.52 + 1.1) * cfg.gpuAmp + spike * cfg.gpuAmp * 0.5);
    const diskCTotal = 512 * GIB;
    const diskDTotal = 1024 * GIB;
    const diskCUsed = Math.round(diskCTotal * Math.min(0.96, cfg.diskCUsedRatio + (spike ? 0.004 : 0)));
    const diskDUsed = Math.round(diskDTotal * cfg.diskDUsedRatio);
    const totalDisk = diskCTotal + diskDTotal;
    const usedDisk = diskCUsed + diskDUsed;
    const diskPercent = clampPercent((diskCUsed / diskCTotal) * 100);

    return {
      cpu,
      freqGhz: Math.round((cfg.cpuFreqBase + wave1 * 0.45) * 100) / 100,
      memory,
      memRatio,
      gpu,
      diskCTotal,
      diskCUsed,
      diskDTotal,
      diskDUsed,
      totalDisk,
      usedDisk,
      diskPercent,
    };
  }

  return {
    getProfile: () => profile,
    setProfile: (next: SampleProfile) => {
      profile = next;
    },

    stepBackHistory(count: number, stepMs: number, endMs = Date.now()) {
      const out: Array<{ timestampMs: number; cpu: number; memory: number; gpu: number; disk: number }> = [];
      for (let i = count - 1; i >= 0; i -= 1) {
        const m = computeMetrics(tick - i, profile);
        out.push({
          timestampMs: endMs - i * stepMs,
          cpu: m.cpu,
          memory: m.memory,
          gpu: m.gpu,
          disk: m.diskPercent,
        });
      }
      return out;
    },

    async getSnapshot(): Promise<SystemSnapshot> {
      tick += 1;
      const m = computeMetrics(tick, profile);
      const totalMem = 16 * GIB;
      const usedMem = Math.round(totalMem * m.memRatio);
      const availableMem = Math.max(0, totalMem - usedMem);
      const diskCAvail = m.diskCTotal - m.diskCUsed;
      const diskDAvail = m.diskDTotal - m.diskDUsed;

      return {
        cpu: {
          usagePercent: m.cpu,
          model: 'Intel Core i7-10750H',
          manufacturer: 'Intel',
          cores: 6,
          threads: 12,
          frequencyGhz: m.freqGhz,
        },
        memory: {
          usedBytes: usedMem,
          totalBytes: totalMem,
          availableBytes: availableMem,
          usagePercent: m.memory,
        },
        gpu: {
          available: true,
          usagePercent: m.gpu,
          model: 'NVIDIA GeForce GTX 1650',
          manufacturer: 'NVIDIA',
          dedicatedBytes: 4 * GIB,
          usedDedicatedBytes: Math.round(4 * GIB * (m.gpu / 100) * 0.65),
          sharedBytes: 8 * GIB,
        },
        storage: {
          usedBytes: m.usedDisk,
          totalBytes: m.totalDisk,
          availableBytes: m.totalDisk - m.usedDisk,
          usagePercent: m.diskPercent,
          volumes: [
            {
              name: 'Windows (C:)',
              mountPoint: 'C:\\',
              fileSystem: 'NTFS',
              usedBytes: m.diskCUsed,
              totalBytes: m.diskCTotal,
              availableBytes: diskCAvail,
              usagePercent: clampPercent((m.diskCUsed / m.diskCTotal) * 100),
              diskKind: 'NVMe SSD',
            },
            {
              name: 'Data (D:)',
              mountPoint: 'D:\\',
              fileSystem: 'NTFS',
              usedBytes: m.diskDUsed,
              totalBytes: m.diskDTotal,
              availableBytes: diskDAvail,
              usagePercent: clampPercent((m.diskDUsed / m.diskDTotal) * 100),
              diskKind: 'HDD',
            },
          ],
        },
        health: {
          cpu: classifyHealth(m.cpu),
          memory: classifyHealth(m.memory),
          gpu: classifyHealth(m.gpu),
          storage: classifyStorageHealth(m.diskPercent),
        },
        uptimeSecs: baseUptime + tick * 3,
        sampledAt: now(),
      };
    },

    async getHardwareInfo(): Promise<HardwareInfo> {
      return {
        processor: {
          model: 'Intel Core i7-10750H',
          manufacturer: 'Intel',
          cores: 6,
          threads: 12,
          baseFrequencyGhz: 2.6,
        },
        memory: {
          installedRamBytes: 16 * GIB,
          memoryType: 'DDR4',
          speedMts: 2933,
          slotsUsed: '2 of 2',
        },
        graphics: {
          available: true,
          model: 'NVIDIA GeForce GTX 1650',
          manufacturer: 'NVIDIA',
          dedicatedMemoryBytes: 4 * GIB,
          sharedMemoryBytes: 8 * GIB,
        },
        operatingSystem: {
          edition: 'Windows 10 Pro',
          version: '22H2',
          architecture: '64-bit (x64)',
          osBuild: '19045.5487',
        },
        sampledAt: now(),
      };
    },

    async listRunningApplications(): Promise<RunningApplication[]> {
      tick += 1;
      const cfg = PROFILE_CONFIG[profile];
      return BASE_APPS.map((app, index) => {
        const baseCpu = BASE_APP_CPU[index] ?? 0.2;
        const delta = app.status === 'Suspended' ? 0 : Math.sin(tick * 0.7 + index) * 0.4;
        return {
          ...app,
          cpuPercent: clampPercent(Math.max(0, baseCpu * cfg.appCpuScale + delta)),
        };
      }).sort((a, b) => b.cpuPercent - a.cpuPercent || b.memoryBytes - a.memoryBytes);
    },
  };
}

export function createInMemorySystemClient(
  options: InMemorySystemAdapterOptions = {},
): SystemClient {
  return createSampleSystemSimulator(options);
}
