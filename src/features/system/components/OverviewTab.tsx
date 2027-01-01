import type {
  MetricSample,
  SystemMetricKey,
  SystemRangeKey,
  SystemSnapshot,
} from '../../../types/system.ts';
import { PerformanceMonitorCard } from './PerformanceMonitorCard.tsx';
import { SystemHealthCard } from './SystemHealthCard.tsx';
import { SystemKpiCards } from './SystemKpiCards.tsx';

export interface OverviewTabProps {
  snapshot: SystemSnapshot;
  history: readonly MetricSample[];
  selectedMetric: SystemMetricKey;
  selectedRange: SystemRangeKey;
  lastUpdatedAt: string | null;
  onSelectMetric: (metric: SystemMetricKey) => void;
  onSelectRange: (range: SystemRangeKey) => void;
  onInspectMetric: (metric: SystemMetricKey) => void;
  onOpenStorage: () => void;
}

export function OverviewTab({
  snapshot,
  history,
  selectedMetric,
  selectedRange,
  lastUpdatedAt,
  onSelectMetric,
  onSelectRange,
  onInspectMetric,
  onOpenStorage,
}: OverviewTabProps) {
  return (
    <div className="flex flex-col gap-4">
      <SystemKpiCards
        snapshot={snapshot}
        history={history}
        onInspectMetric={onInspectMetric}
        onOpenStorage={onOpenStorage}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <PerformanceMonitorCard
            history={history}
            selectedMetric={selectedMetric}
            selectedRange={selectedRange}
            onSelectMetric={onSelectMetric}
            onSelectRange={onSelectRange}
            gpuAvailable={snapshot.gpu.available}
            heightClass="h-52"
          />
        </div>

        <div className="min-w-0 lg:col-span-4">
          <SystemHealthCard snapshot={snapshot} lastUpdatedAt={lastUpdatedAt} />
        </div>
      </div>
    </div>
  );
}
