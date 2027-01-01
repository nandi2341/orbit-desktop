import {
  ArrowUpRight,
  Bell,
  Calendar,
  LayoutGrid,
  Music,
  Timer,
} from 'lucide-react';
import { ThemeToggleSwitch } from '../../theme-studio/components/ThemeToggleSwitch.tsx';
import type {
  OrbitBarIntegrationConfig,
  OrbitBarNotificationVisibility,
} from '../../../types/orbitBar.ts';
import { OrbitBarCardHeader, OrbitBarSelect } from './OrbitBarControls.tsx';

export interface IntegrationSubTabProps {
  integration: OrbitBarIntegrationConfig;
  onChange: (patch: Partial<OrbitBarIntegrationConfig>) => void;
  onOpenNotificationsSettings: () => void;
  onOpenWidgetCenter: () => void;
}

const NOTIFICATION_VISIBILITY_OPTIONS: readonly {
  value: OrbitBarNotificationVisibility;
  label: string;
}[] = [
  { value: 'always', label: 'Always' },
  { value: 'unread-only', label: 'Unread only' },
  { value: 'expanded-only', label: 'Expanded only' },
];

export function IntegrationSubTab({
  integration,
  onChange,
  onOpenNotificationsSettings,
  onOpenWidgetCenter,
}: IntegrationSubTabProps) {
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Focus */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Timer size={16} strokeWidth={1.85} />}
          title="Focus"
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-int-focus-show"
              label="Show Focus Timer"
              checked={integration.focusShowTimer}
              onChange={(focusShowTimer) => onChange({ focusShowTimer })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-focus-status"
              label="Session status"
              checked={integration.focusSessionStatus}
              onChange={(focusSessionStatus) => onChange({ focusSessionStatus })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-focus-remaining"
              label="Remaining time"
              checked={integration.focusRemainingTime}
              onChange={(focusRemainingTime) => onChange({ focusRemainingTime })}
            />
          </div>
          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-int-focus-quick"
              label="Quick access to Focus"
              checked={integration.focusQuickAccess}
              onChange={(focusQuickAccess) => onChange({ focusQuickAccess })}
            />
          </div>
        </div>
      </section>

      {/* Music */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Music size={16} strokeWidth={1.85} />}
          title="Music"
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-int-music-show"
              label="Show Music Indicator"
              checked={integration.musicShowIndicator}
              onChange={(musicShowIndicator) => onChange({ musicShowIndicator })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-music-track"
              label="Current track"
              checked={integration.musicCurrentTrack}
              onChange={(musicCurrentTrack) => onChange({ musicCurrentTrack })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-music-state"
              label="Playback state"
              checked={integration.musicPlaybackState}
              onChange={(musicPlaybackState) => onChange({ musicPlaybackState })}
            />
          </div>
          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-int-music-controls"
              label="Quick music controls"
              description="External players may not support playback controls."
              checked={integration.musicQuickControls}
              onChange={(musicQuickControls) => onChange({ musicQuickControls })}
            />
          </div>
        </div>
      </section>

      {/* Tasks & calendar */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Calendar size={16} strokeWidth={1.85} />}
          title="Tasks & calendar"
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-int-tasks-summary"
              label="Today's task summary"
              checked={integration.tasksTodaySummary}
              onChange={(tasksTodaySummary) => onChange({ tasksTodaySummary })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-tasks-open"
              label="Open Tasks from the summary"
              checked={integration.tasksOpenFromSummary}
              onChange={(tasksOpenFromSummary) => onChange({ tasksOpenFromSummary })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-calendar-next"
              label="Next calendar event"
              checked={integration.calendarNextEvent}
              onChange={(calendarNextEvent) => onChange({ calendarNextEvent })}
            />
          </div>
          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-int-calendar-shortcut"
              label="Calendar shortcut & event access"
              checked={integration.calendarShortcutAccess}
              onChange={(calendarShortcutAccess) =>
                onChange({ calendarShortcutAccess })
              }
            />
          </div>
        </div>
      </section>

      {/* Notifications */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<Bell size={16} strokeWidth={1.85} />}
          title="Notifications"
          action={
            <button
              type="button"
              onClick={onOpenNotificationsSettings}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <span>Notification settings</span>
              <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          }
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-int-notif-show"
              label="Show notification indicator"
              checked={integration.notificationsShowIndicator}
              onChange={(notificationsShowIndicator) =>
                onChange({ notificationsShowIndicator })
              }
            />
          </div>
          <div className="pt-3.5">
            <OrbitBarSelect
              id="orbit-int-notif-visibility"
              label="Visibility"
              value={integration.notificationsVisibility}
              options={NOTIFICATION_VISIBILITY_OPTIONS}
              onChange={(notificationsVisibility) =>
                onChange({ notificationsVisibility })
              }
            />
          </div>
        </div>
      </section>

      {/* Widget Center */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5">
        <OrbitBarCardHeader
          icon={<LayoutGrid size={16} strokeWidth={1.85} />}
          title="Widget Center"
          action={
            <button
              type="button"
              onClick={onOpenWidgetCenter}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <span>Open center</span>
              <ArrowUpRight size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          }
        />

        <div className="divide-y divide-border-subtle">
          <div className="pb-3.5">
            <ThemeToggleSwitch
              id="orbit-int-widgets-manage"
              label="Manage widgets & active widgets"
              checked={integration.widgetsManageActive}
              onChange={(widgetsManageActive) => onChange({ widgetsManageActive })}
            />
          </div>
          <div className="py-3.5">
            <ThemeToggleSwitch
              id="orbit-int-widgets-visibility"
              label="Show or hide all widgets"
              checked={integration.widgetsShowHideAll}
              onChange={(widgetsShowHideAll) => onChange({ widgetsShowHideAll })}
            />
          </div>
          <div className="pt-3.5">
            <ThemeToggleSwitch
              id="orbit-int-widgets-arrange"
              label="Arrange desktop widgets"
              checked={integration.widgetsArrangeDesktop}
              onChange={(widgetsArrangeDesktop) => onChange({ widgetsArrangeDesktop })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
