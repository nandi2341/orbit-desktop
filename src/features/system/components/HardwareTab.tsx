import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Cpu, Laptop, MemoryStick, Monitor } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { HardwareInfo } from '../../../types/system.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatGb,
  formatHardwareInfoForClipboard,
  SYSTEM_METRIC_META,
} from '../systemHelpers.ts';

export interface HardwareTabProps {
  hardware: HardwareInfo | null;
  loading: boolean;
  onRetry: () => void;
}

interface SpecCardDef {
  id: string;
  title: string;
  icon: typeof Cpu;
  iconClass: string;
  rows: { label: string; value: string }[];
}

export function HardwareTab({ hardware, loading, onRetry }: HardwareTabProps) {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (!hardware) return;
    const text = formatHardwareInfoForClipboard(hardware);
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard API is unavailable in this environment.');
      }
      await navigator.clipboard.writeText(text);
      setCopyError(null);
      setCopied(true);
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        setCopied(false);
      }, 2000);
    } catch {
      setCopied(false);
      setCopyError('Could not copy hardware information to clipboard.');
    }
  }

  if (loading && !hardware) {
    return (
      <div className="rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center text-sm text-text-muted">
        Loading hardware specifications...
      </div>
    );
  }

  if (!hardware) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
        <p className="text-sm font-medium text-text-primary">
          Hardware information is not available yet.
        </p>
        <p className="text-xs text-text-muted">
          Retry reading local system details from your device.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  const cards: SpecCardDef[] = [
    {
      id: 'processor',
      title: 'Processor',
      icon: Cpu,
      iconClass: SYSTEM_METRIC_META.cpu.textClass,
      rows: [
        { label: 'Model', value: hardware.processor.model },
        { label: 'Manufacturer', value: hardware.processor.manufacturer },
        {
          label: 'Cores',
          value:
            hardware.processor.cores !== null ? String(hardware.processor.cores) : 'Unavailable',
        },
        { label: 'Threads', value: String(hardware.processor.threads) },
        {
          label: 'Base frequency',
          value:
            hardware.processor.baseFrequencyGhz !== null
              ? `${hardware.processor.baseFrequencyGhz.toFixed(2)} GHz`
              : 'Unavailable',
        },
      ],
    },
    {
      id: 'memory',
      title: 'Memory',
      icon: MemoryStick,
      iconClass: SYSTEM_METRIC_META.memory.textClass,
      rows: [
        { label: 'Installed RAM', value: formatGb(hardware.memory.installedRamBytes) },
        { label: 'Type', value: hardware.memory.memoryType ?? 'Unavailable' },
        {
          label: 'Speed',
          value:
            hardware.memory.speedMts !== null
              ? `${hardware.memory.speedMts} MT/s`
              : 'Unavailable',
        },
        { label: 'Slots used', value: hardware.memory.slotsUsed ?? 'Unavailable' },
      ],
    },
    {
      id: 'graphics',
      title: 'Graphics',
      icon: Monitor,
      iconClass: SYSTEM_METRIC_META.gpu.textClass,
      rows: [
        { label: 'Model', value: hardware.graphics.model ?? 'Unavailable' },
        { label: 'Manufacturer', value: hardware.graphics.manufacturer ?? 'Unavailable' },
        {
          label: 'Dedicated memory',
          value:
            hardware.graphics.dedicatedMemoryBytes && hardware.graphics.dedicatedMemoryBytes > 0
              ? formatGb(hardware.graphics.dedicatedMemoryBytes)
              : 'Unavailable',
        },
        {
          label: 'Shared memory',
          value:
            hardware.graphics.sharedMemoryBytes && hardware.graphics.sharedMemoryBytes > 0
              ? formatGb(hardware.graphics.sharedMemoryBytes)
              : 'Unavailable',
        },
      ],
    },
    {
      id: 'os',
      title: 'Operating system',
      icon: Laptop,
      iconClass: 'text-accent',
      rows: [
        { label: 'Edition', value: hardware.operatingSystem.edition },
        { label: 'Version', value: hardware.operatingSystem.version ?? 'Unavailable' },
        { label: 'Architecture', value: hardware.operatingSystem.architecture },
        { label: 'OS build', value: hardware.operatingSystem.osBuild ?? 'Unavailable' },
      ],
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-text-primary">Hardware Information</h3>
        <div className="flex items-center gap-2">
          {copyError ? (
            <span role="alert" className="text-xs text-danger">
              {copyError}
            </span>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => {
              void handleCopy();
            }}
            aria-live="polite"
            className="h-9 px-3.5"
          >
            {copied ? (
              <>
                <Check size={14} strokeWidth={2.2} className="text-ready" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy size={14} strokeWidth={1.85} aria-hidden="true" />
                <span>Copy information</span>
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <section
              key={card.id}
              aria-label={card.title}
              className="flex min-w-0 flex-col rounded-xl border border-border-subtle bg-surface p-5 shadow-card"
            >
              <div className="mb-2 flex items-center gap-2.5">
                <Icon
                  size={17}
                  strokeWidth={1.85}
                  className={cn('shrink-0', card.iconClass)}
                  aria-hidden="true"
                />
                <h4 className="text-sm font-semibold text-text-primary">{card.title}</h4>
              </div>

              <dl className="m-0 flex flex-col divide-y divide-border-subtle">
                {card.rows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-4 py-3 text-xs"
                  >
                    <dt className="shrink-0 text-text-muted">{row.label}</dt>
                    <dd
                      className={cn(
                        'm-0 min-w-0 truncate text-right font-semibold tabular-nums',
                        row.value === 'Unavailable' ? 'text-text-muted font-medium' : 'text-text-primary',
                      )}
                      title={row.value}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          );
        })}
      </div>
    </div>
  );
}
