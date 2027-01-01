import { ArrowUpRight, Leaf, Monitor, RotateCcw } from 'lucide-react';
import { useWidgetCenterStore } from '../../stores/widgetCenterStore.ts';
import { OrbitBarCardHeader } from '../settings/orbit-bar/OrbitBarControls.tsx';
import { WidgetToggleRow } from './WidgetToggleRow.tsx';

export function WidgetBehaviorSubTab() {
  const config = useWidgetCenterStore((s) => s.config);
  const startWithWindowsSupported = useWidgetCenterStore((s) => s.startWithWindowsSupported);
  const alwaysOnTopSupported = useWidgetCenterStore((s) => s.alwaysOnTopSupported);
  const clickThroughSupported = useWidgetCenterStore((s) => s.clickThroughSupported);
  const updateBehavior = useWidgetCenterStore((s) => s.updateBehavior);
  const restoreDefaultPositions = useWidgetCenterStore((s) => s.restoreDefaultPositions);
  const openArrangeOverlay = useWidgetCenterStore((s) => s.openArrangeOverlay);

  const { behavior } = config;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(280px,1fr)]">
      {/* Left column: Visibility & positioning */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Monitor size={16} strokeWidth={1.9} />}
          title="Visibility & positioning"
        />

        <div className="flex flex-col divide-y divide-border-subtle">
          <WidgetToggleRow
            id="widget-behavior-show"
            label="Show widgets"
            description="Show or hide all widgets without changing individual switches."
            checked={behavior.showWidgets}
            onChange={(showWidgets) => void updateBehavior({ showWidgets })}
          />
          <WidgetToggleRow
            id="widget-behavior-autostart"
            label="Start widgets with Windows"
            description={
              startWithWindowsSupported
                ? 'Launch your desktop widgets automatically when signing in to Windows.'
                : 'Preference is saved locally. Native Windows autostart is not yet enabled in this single-window build.'
            }
            note={startWithWindowsSupported ? undefined : 'Preference saved'}
            checked={behavior.startWithWindows}
            onChange={(startWithWindows) => void updateBehavior({ startWithWindows })}
          />
          <WidgetToggleRow
            id="widget-behavior-top"
            label="Always on top"
            description={
              alwaysOnTopSupported
                ? 'Keep widgets above other windows.'
                : 'Keep widgets above other surfaces in the desktop preview (native multi-window z-order is not active).'
            }
            checked={behavior.alwaysOnTop}
            onChange={(alwaysOnTop) => void updateBehavior({ alwaysOnTop })}
          />
          <WidgetToggleRow
            id="widget-behavior-lock"
            label="Lock widget position"
            description="Prevent dragging, resizing, and alignment changes in arrange mode."
            checked={behavior.lockPosition}
            onChange={(lockPosition) => void updateBehavior({ lockPosition })}
          />
          <WidgetToggleRow
            id="widget-behavior-remember"
            label="Remember widget positions"
            description="Use saved sizes and positions when switching layouts."
            checked={behavior.rememberPositions}
            onChange={(rememberPositions) => void updateBehavior({ rememberPositions })}
          />
          <WidgetToggleRow
            id="widget-behavior-snap"
            label="Snap to screen edges"
            description="Align widgets when dragged near the desktop boundary."
            checked={behavior.snapToEdges}
            onChange={(snapToEdges) => void updateBehavior({ snapToEdges })}
          />
          <WidgetToggleRow
            id="widget-behavior-fullscreen"
            label="Hide widgets in fullscreen"
            description="Hide widgets when the desktop preview enters fullscreen."
            checked={behavior.hideInFullscreen}
            onChange={(hideInFullscreen) => void updateBehavior({ hideInFullscreen })}
          />
          <WidgetToggleRow
            id="widget-behavior-clickthrough"
            label="Click-through mode"
            description={
              clickThroughSupported
                ? 'Let pointer events pass through visible desktop widgets.'
                : 'Preference is saved locally. Native click-through requires a separate desktop host window.'
            }
            note={clickThroughSupported ? undefined : 'Single-window'}
            checked={behavior.clickThroughMode}
            onChange={(clickThroughMode) => void updateBehavior({ clickThroughMode })}
          />
        </div>
      </section>

      {/* Right column: Performance + Desktop layout */}
      <div className="flex flex-col gap-5">
        <section className="rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<Leaf size={16} strokeWidth={1.9} />}
            title="Performance"
          />

          <div className="flex flex-col divide-y divide-border-subtle">
            <WidgetToggleRow
              id="widget-perf-pause"
              label="Pause widget animations"
              description="Freeze clock ticks and ORBIT Singularity motion."
              checked={behavior.pauseAnimations}
              onChange={(pauseAnimations) => void updateBehavior({ pauseAnimations })}
            />
            <WidgetToggleRow
              id="widget-perf-reduced-fx"
              label="Reduced visual effects"
              description="Simplify translucent surfaces and remove widget shadows."
              checked={behavior.reducedVisualEffects}
              onChange={(reducedVisualEffects) =>
                void updateBehavior({ reducedVisualEffects })
              }
            />
            <WidgetToggleRow
              id="widget-perf-eco"
              label="Eco Mode"
              description="Pause motion, simplify effects, and reduce refresh activity."
              checked={behavior.ecoMode}
              onChange={(ecoMode) => void updateBehavior({ ecoMode })}
            />
            <WidgetToggleRow
              id="widget-perf-refresh"
              label="Reduced refresh activity"
              description="Set a one-minute minimum interval for System Monitor."
              checked={behavior.reducedRefreshActivity}
              onChange={(reducedRefreshActivity) =>
                void updateBehavior({ reducedRefreshActivity })
              }
            />
          </div>
        </section>

        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <OrbitBarCardHeader
            icon={<RotateCcw size={16} strokeWidth={1.9} />}
            title="Desktop layout"
          />

          <p className="-mt-2 text-xs leading-relaxed text-text-muted">
            Return all widgets to their default positions and sizes without removing any.
          </p>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void restoreDefaultPositions()}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-bg px-3 text-xs font-medium text-text-primary transition-colors hover:border-border-strong hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <span>Restore default positions</span>
            </button>

            <button
              type="button"
              onClick={openArrangeOverlay}
              className="inline-flex items-center gap-1 rounded-sm text-xs font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
            >
              <span>Preview desktop</span>
              <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
