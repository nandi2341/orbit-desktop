import { Bell } from 'lucide-react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import { useNotificationsStore } from '../../stores/notificationsStore.ts';
import { ThemeToggleSwitch } from '../theme-studio/components/ThemeToggleSwitch.tsx';

/**
 * Settings > Notifications tab aligned with `design/reference/09-desktop-customization/notification-setting.jpg`.
 */
export function NotificationsTab() {
  const notifications = useDesktopCustomizationStore((s) => s.notifications);
  const updateNotifications = useDesktopCustomizationStore(
    (s) => s.updateNotifications,
  );
  const unreadCount = useNotificationsStore((s) => s.unreadCount);

  return (
    <section className="overflow-hidden rounded-xl border border-border-subtle bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Bell size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Notifications</h3>
        </div>
        <span className="text-xs text-text-muted tabular-nums">
          {unreadCount} unread
        </span>
      </div>

      <div className="divide-y divide-border-subtle px-5">
        <div className="py-4">
          <ThemeToggleSwitch
            id="notifications-unread-indicator"
            checked={notifications.unreadIndicator}
            onChange={(checked) => {
              void updateNotifications({ unreadIndicator: checked });
            }}
            label="Unread indicator"
            description="Show a dot on the bell for unread notifications."
          />
        </div>

        <div className="py-4">
          <ThemeToggleSwitch
            id="notifications-upcoming-events"
            checked={notifications.upcomingEvents}
            onChange={(checked) => {
              void updateNotifications({ upcomingEvents: checked });
            }}
            label="Upcoming events"
            description="Show your next event in Notifications."
          />
        </div>

        <div className="py-4">
          <ThemeToggleSwitch
            id="notifications-daily-habits"
            checked={notifications.dailyHabits}
            onChange={(checked) => {
              void updateNotifications({ dailyHabits: checked });
            }}
            label="Daily habits"
            description="Include habit reminders and today's progress."
          />
        </div>
      </div>
    </section>
  );
}
