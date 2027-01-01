import { useEffect, useRef, useState } from 'react';
import { Bell, Calendar, CheckCheck, Moon, Repeat, Sun, Timer } from 'lucide-react';
import { getRouteMeta } from '../../app/routes.ts';
import { OrbitBar } from '../../features/orbit-bar';
import { useAppStore } from '../../stores/appStore.ts';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import {
  useNotificationsStore,
  type OrbitNotificationSource,
} from '../../stores/notificationsStore.ts';
import { useThemeStore } from '../../stores/themeStore.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ROUTE_ICONS } from './routeIcons.tsx';

function getNotificationIcon(source: OrbitNotificationSource) {
  switch (source) {
    case 'calendar':
      return Calendar;
    case 'habits':
      return Repeat;
    case 'focus':
      return Timer;
  }
}

export function TopBar() {
  const activeRoute = useAppStore((state) => state.activeRoute);
  const navigate = useAppStore((state) => state.navigate);
  const mode = useThemeStore((state) => state.mode);
  const toggleMode = useThemeStore((state) => state.toggleMode);
  const showOrbitBar = useDesktopCustomizationStore(
    (state) => state.general.showOrbitBar,
  );
  const showUnreadIndicator = useDesktopCustomizationStore(
    (state) => state.notifications.unreadIndicator,
  );
  const notifications = useNotificationsStore((state) => state.items);
  const unreadCount = useNotificationsStore((state) => state.unreadCount);
  const markAsRead = useNotificationsStore((state) => state.markAsRead);
  const markAllAsRead = useNotificationsStore((state) => state.markAllAsRead);

  const [notifOpen, setNotifOpen] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement>(null);
  const notifButtonRef = useRef<HTMLButtonElement>(null);

  const meta = getRouteMeta(activeRoute);
  const Icon = ROUTE_ICONS[activeRoute];
  const isDark = mode === 'dark';
  const showUnreadDot = showUnreadIndicator && unreadCount > 0;

  useEffect(() => {
    if (!notifOpen) return;

    function handlePointerDown(event: PointerEvent) {
      if (
        notifContainerRef.current &&
        event.target instanceof Node &&
        !notifContainerRef.current.contains(event.target)
      ) {
        setNotifOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setNotifOpen(false);
        notifButtonRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [notifOpen]);

  return (
    <header className="orbit-glass relative z-[var(--z-overlay)] grid h-[var(--shell-header-height)] shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-border-subtle px-5">
      <div className="flex min-w-0 items-center gap-2.5 justify-self-start">
        <Icon size={17} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
        <div className="flex min-w-0 items-baseline gap-2">
          <h1 className="truncate text-[15px] font-semibold text-text-primary">{meta.name}</h1>
          <span className="hidden truncate text-xs text-text-muted xl:inline">{meta.phase}</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-center justify-self-center">
        {showOrbitBar ? <OrbitBar /> : null}
      </div>

      <div className="flex shrink-0 items-center gap-2 justify-self-end">
        <Badge
          tone={meta.status === 'prototype' ? 'secondary' : 'neutral'}
          className="hidden lg:inline-flex"
        >
          {meta.status === 'prototype' ? 'Approved Prototype' : 'Planned Module'}
        </Badge>

        {/* Notifications bell + popover */}
        <div ref={notifContainerRef} className="relative flex shrink-0 items-center">
          <button
            ref={notifButtonRef}
            type="button"
            aria-label={
              unreadCount > 0
                ? `Notifications (${unreadCount} unread)`
                : 'Notifications'
            }
            aria-expanded={notifOpen}
            aria-haspopup="dialog"
            onClick={() => setNotifOpen((prev) => !prev)}
            className="relative inline-flex h-8 w-8 items-center justify-center rounded-md border border-border bg-surface text-text-secondary transition-colors duration-[var(--duration-fast)] hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <Bell size={14} strokeWidth={1.9} aria-hidden="true" />
            {showUnreadDot ? (
              <span
                data-testid="topbar-unread-dot"
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 h-2 w-2 rounded-pill bg-accent"
              />
            ) : null}
          </button>

          {notifOpen ? (
            <div
              role="dialog"
              aria-label="Notifications"
              className="absolute top-[calc(100%+8px)] right-0 z-[var(--z-overlay)] flex w-[320px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-md"
            >
              <div className="flex items-center justify-between gap-2 border-b border-border-subtle px-4 py-3">
                <span className="text-xs font-semibold text-text-primary">
                  Notifications
                  {unreadCount > 0 ? (
                    <span className="ml-1.5 text-text-muted tabular-nums">
                      ({unreadCount} unread)
                    </span>
                  ) : null}
                </span>
                {unreadCount > 0 ? (
                  <button
                    type="button"
                    onClick={markAllAsRead}
                    className="inline-flex items-center gap-1 rounded-sm text-[11px] font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <CheckCheck size={12} strokeWidth={2} aria-hidden="true" />
                    <span>Mark all read</span>
                  </button>
                ) : null}
              </div>

              {notifications.length === 0 ? (
                <div className="px-4 py-6 text-center text-xs text-text-muted">
                  You are all caught up. Enable Upcoming events or Daily habits in Settings to see reminders here.
                </div>
              ) : (
                <ul className="max-h-[300px] divide-y divide-border-subtle overflow-y-auto">
                  {notifications.map((item) => {
                    const ItemIcon = getNotificationIcon(item.source);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            markAsRead(item.id);
                            navigate(item.route);
                            setNotifOpen(false);
                          }}
                          className="flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus-ring"
                        >
                          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-bg text-accent">
                            <ItemIcon size={13} strokeWidth={1.9} aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-medium text-text-primary">
                                {item.title}
                              </span>
                              {!item.read && showUnreadIndicator ? (
                                <span
                                  aria-label="Unread"
                                  className="h-1.5 w-1.5 shrink-0 rounded-pill bg-accent"
                                />
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-text-secondary">
                              {item.detail}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          ) : null}
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={toggleMode}
          aria-label={`Switch to ${isDark ? 'light' : 'dark'} theme`}
          title={`Switch to ${isDark ? 'light' : 'dark'} theme`}
        >
          {isDark ? (
            <Sun size={14} strokeWidth={1.9} aria-hidden="true" />
          ) : (
            <Moon size={14} strokeWidth={1.9} aria-hidden="true" />
          )}
          <span className="hidden capitalize sm:inline">{mode}</span>
        </Button>
      </div>
    </header>
  );
}
