import { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AppWindow,
  Cpu,
  FlaskConical,
  HardDrive,
  LayoutGrid,
  Pause,
  Play,
  Radio,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { Button } from '../../components/ui/index.ts';
import { useSystemStore } from '../../stores/systemStore.ts';
import type { SystemMetricKey, SystemTabId } from '../../types/system.ts';
import { cn } from '../../utils/cn.ts';
import { ApplicationsTab } from './components/ApplicationsTab.tsx';
import { HardwareTab } from './components/HardwareTab.tsx';
import { MonitoringSettingsModal } from './components/MonitoringSettingsModal.tsx';
import { OverviewTab } from './components/OverviewTab.tsx';
import { PerformanceTab } from './components/PerformanceTab.tsx';
import { StorageTab } from './components/StorageTab.tsx';
import { formatLastUpdated } from './systemHelpers.ts';

const SYSTEM_TABS: readonly {
  id: SystemTabId;
  label: string;
  icon: typeof LayoutGrid;
}[] = [
  { id: 'overview', label: 'Overview', icon: LayoutGrid },
  { id: 'performance', label: 'Performance', icon: Activity },
  { id: 'hardware', label: 'Hardware', icon: Cpu },
  { id: 'storage', label: 'Storage', icon: HardDrive },
  { id: 'applications', label: 'Applications', icon: AppWindow },
];

/**
 * Phase 11 System Monitor workspace aligned with `design/reference/10-system-workspace/`.
 * Auto-pauses full polling immediately when the user leaves `#/system`.
 */
export function SystemView() {
  const activeTab = useSystemStore((s) => s.activeTab);
  const selectedMetric = useSystemStore((s) => s.selectedMetric);
  const selectedRange = useSystemStore((s) => s.selectedRange);
  const autoRefresh = useSystemStore((s) => s.autoRefresh);
  const refreshIntervalMs = useSystemStore((s) => s.refreshIntervalMs);
  const dataSource = useSystemStore((s) => s.dataSource);
  const sampleProfile = useSystemStore((s) => s.sampleProfile);
  const paused = useSystemStore((s) => s.paused);
  const snapshot = useSystemStore((s) => s.snapshot);
  const hardware = useSystemStore((s) => s.hardware);
  const applications = useSystemStore((s) => s.applications);
  const history = useSystemStore((s) => s.history);
  const lastUpdatedAt = useSystemStore((s) => s.lastUpdatedAt);
  const loading = useSystemStore((s) => s.loading);
  const loadingHardware = useSystemStore((s) => s.loadingHardware);
  const loadingApps = useSystemStore((s) => s.loadingApps);
  const error = useSystemStore((s) => s.error);

  const setActiveTab = useSystemStore((s) => s.setActiveTab);
  const setSelectedMetric = useSystemStore((s) => s.setSelectedMetric);
  const setSelectedRange = useSystemStore((s) => s.setSelectedRange);
  const setConsumerActive = useSystemStore((s) => s.setConsumerActive);
  const togglePause = useSystemStore((s) => s.togglePause);
  const setAutoRefresh = useSystemStore((s) => s.setAutoRefresh);
  const setRefreshIntervalMs = useSystemStore((s) => s.setRefreshIntervalMs);
  const setDataSource = useSystemStore((s) => s.setDataSource);
  const setSampleProfile = useSystemStore((s) => s.setSampleProfile);
  const refreshNow = useSystemStore((s) => s.refreshNow);
  const loadHardware = useSystemStore((s) => s.loadHardware);

  const [settingsOpen, setSettingsOpen] = useState(false);

  // Activate full polling only while `#/system` is mounted.
  useEffect(() => {
    setConsumerActive('system-view', true);
    return () => {
      setConsumerActive('system-view', false);
    };
  }, [setConsumerActive]);

  function handleInspectMetric(metric: SystemMetricKey) {
    setSelectedMetric(metric);
    setActiveTab('performance');
  }

  function handleManualRefresh() {
    void refreshNow({
      includeHardware: activeTab === 'hardware',
      includeApps: activeTab === 'applications',
    });
  }

  const isSample = dataSource === 'sample';

  return (
    <div className="flex w-full max-w-[1220px] min-w-0 flex-col gap-5">
      {/* Header */}
      <div className="flex flex-col gap-0.5">
        <h2 className="text-[22px] leading-tight font-bold tracking-[-0.02em] text-text-primary">
          System
        </h2>
        <p className="text-sm text-text-secondary">
          Monitor resource usage and explore system details.
        </p>
      </div>

      {/* Tab bar + toolbar controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border-subtle">
        <div
          role="tablist"
          aria-label="System monitor views"
          className="flex min-w-0 flex-wrap items-center gap-1"
        >
          {SYSTEM_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'relative inline-flex items-center gap-2 border-b-2 px-3 pb-3 pt-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring',
                  active
                    ? 'border-accent text-text-primary'
                    : 'border-transparent text-text-secondary hover:text-text-primary',
                )}
              >
                <Icon
                  size={15}
                  strokeWidth={1.85}
                  className={active ? 'text-accent' : 'text-text-muted'}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 pb-2">
          <button
            type="button"
            onClick={() => setDataSource(isSample ? 'live' : 'sample')}
            aria-pressed={isSample}
            title={
              isSample
                ? 'Using simulated sample data. Click to switch to Live data.'
                : 'Using live device data. Click to switch to Sample data.'
            }
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-pill border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
              isSample
                ? 'border-accent-border bg-accent-soft text-accent'
                : 'border-ready-border bg-ready-soft text-ready',
            )}
          >
            {isSample ? (
              <FlaskConical size={13} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <Radio size={13} strokeWidth={1.9} aria-hidden="true" />
            )}
            <span>{isSample ? 'Sample data' : 'Live data'}</span>
          </button>

          <button
            type="button"
            onClick={togglePause}
            aria-pressed={paused}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
              paused
                ? 'border-warning-border bg-warning-soft text-warning'
                : 'border-border-subtle bg-surface text-text-primary hover:bg-surface-hover',
            )}
          >
            {paused ? (
              <>
                <Play size={13} strokeWidth={2} aria-hidden="true" />
                <span>Resume</span>
              </>
            ) : (
              <>
                <Pause size={13} strokeWidth={2} aria-hidden="true" />
                <span>Pause</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="Refresh system data"
            title="Refresh now"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-surface text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <RefreshCw size={14} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            aria-label="Open monitoring settings"
            title="Monitoring settings"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-border-subtle bg-surface text-text-secondary transition-colors hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <SlidersHorizontal size={14} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-danger-border bg-danger-soft px-3.5 py-2.5 text-xs text-danger"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{error}</span>
          </span>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleManualRefresh}
            className="h-7 shrink-0 px-2.5 text-xs"
          >
            Retry
          </Button>
        </div>
      ) : null}

      {/* Tab panels */}
      <div role="tabpanel" aria-label={`${activeTab} panel`}>
        {loading && !snapshot && activeTab !== 'hardware' && activeTab !== 'applications' ? (
          <div className="rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center text-sm text-text-muted">
            Reading system metrics...
          </div>
        ) : activeTab === 'overview' && snapshot ? (
          <OverviewTab
            snapshot={snapshot}
            history={history}
            selectedMetric={selectedMetric}
            selectedRange={selectedRange}
            lastUpdatedAt={lastUpdatedAt}
            onSelectMetric={setSelectedMetric}
            onSelectRange={setSelectedRange}
            onInspectMetric={handleInspectMetric}
            onOpenStorage={() => setActiveTab('storage')}
          />
        ) : activeTab === 'performance' ? (
          <PerformanceTab
            history={history}
            selectedMetric={selectedMetric}
            selectedRange={selectedRange}
            gpuAvailable={snapshot?.gpu.available ?? false}
            onSelectMetric={setSelectedMetric}
            onSelectRange={setSelectedRange}
          />
        ) : activeTab === 'hardware' ? (
          <HardwareTab
            hardware={hardware}
            loading={loadingHardware}
            onRetry={() => {
              void loadHardware(true);
            }}
          />
        ) : activeTab === 'storage' && snapshot ? (
          <StorageTab storage={snapshot.storage} />
        ) : activeTab === 'applications' ? (
          <ApplicationsTab applications={applications} loading={loadingApps} />
        ) : (
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border-subtle bg-surface px-6 py-12 text-center">
            <p className="text-sm font-medium text-text-primary">No system snapshot available.</p>
            <p className="text-xs text-text-muted">
              Click Refresh or switch to Sample data to inspect the workspace.
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={handleManualRefresh}>
              Refresh
            </Button>
          </div>
        )}
      </div>

      {/* Subtle timestamp footer on non-overview tabs */}
      {activeTab !== 'overview' ? (
        <div className="flex justify-end text-[11px] text-text-muted tabular-nums">
          Last updated {formatLastUpdated(lastUpdatedAt)}
        </div>
      ) : null}

      <MonitoringSettingsModal
        open={settingsOpen}
        autoRefresh={autoRefresh}
        refreshIntervalMs={refreshIntervalMs}
        dataSource={dataSource}
        sampleProfile={sampleProfile}
        lastUpdatedAt={lastUpdatedAt}
        onClose={() => setSettingsOpen(false)}
        onChangeAutoRefresh={setAutoRefresh}
        onChangeRefreshInterval={setRefreshIntervalMs}
        onChangeDataSource={setDataSource}
        onChangeSampleProfile={setSampleProfile}
      />
    </div>
  );
}
