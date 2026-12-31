import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { ORBIT_ROUTES } from '../../app/routes.ts';
import { useAppStore } from '../../stores/appStore.ts';
import type { ModuleGroup, OrbitModuleMeta } from '../../types/app.ts';
import { cn } from '../../utils/cn.ts';
import { Button } from '../ui/Button.tsx';
import { Divider } from '../ui/Divider.tsx';
import { OrbitLogoMark } from '../ui/OrbitLogoMark.tsx';
import { ROUTE_ICONS } from './routeIcons.tsx';

const GROUP_LABELS: Record<ModuleGroup, string> = {
  core: 'Core Modules',
  planned: 'Planned',
  system: 'System',
};

const GROUP_ORDER: readonly ModuleGroup[] = ['core', 'planned', 'system'];

function groupRoutes(routes: readonly OrbitModuleMeta[]) {
  return GROUP_ORDER.map((group) => ({
    group,
    label: GROUP_LABELS[group],
    items: routes.filter((route) => route.group === group),
  })).filter((entry) => entry.items.length > 0);
}

const GROUPED_ROUTES = groupRoutes(ORBIT_ROUTES);

export function Sidebar() {
  const activeRoute = useAppStore((state) => state.activeRoute);
  const collapsed = useAppStore((state) => state.sidebarCollapsed);
  const navigate = useAppStore((state) => state.navigate);
  const toggleSidebar = useAppStore((state) => state.toggleSidebar);

  return (
    <aside
      aria-label="Primary navigation"
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border-subtle bg-surface transition-[width] duration-[var(--duration-base)] ease-[var(--ease-standard)]',
        collapsed ? 'w-[var(--shell-sidebar-collapsed-width)]' : 'w-[var(--shell-sidebar-width)]',
      )}
    >
      {/* Brand lockup */}
      <div
        className={cn(
          'flex h-[var(--shell-header-height)] shrink-0 items-center border-b border-border-subtle',
          collapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className={cn(
            'flex min-w-0 items-center gap-2.5 rounded-md p-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
            collapsed && 'justify-center',
          )}
          title="ORBIT Dashboard"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-text-primary">
            <OrbitLogoMark size={22} />
          </span>
          {!collapsed ? (
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold tracking-[0.08em] text-text-primary">
                ORBIT
              </span>
              <span className="truncate text-[11px] text-text-muted">v0.1.0</span>
            </span>
          ) : null}
        </button>

        {!collapsed ? (
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={toggleSidebar}
            aria-label="Collapse sidebar"
            title="Collapse sidebar"
          >
            <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      {/* Grouped module navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3">
        <div className="flex flex-col gap-4">
          {GROUPED_ROUTES.map(({ group, label, items }, groupIndex) => (
            <div key={group} className="flex flex-col gap-1">
              {!collapsed ? (
                <span className="px-2.5 pb-1 text-[11px] font-semibold tracking-[0.06em] text-text-muted uppercase">
                  {label}
                </span>
              ) : groupIndex > 0 ? (
                <Divider className="mx-auto my-1 w-8" />
              ) : null}

              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {items.map((route) => {
                  const Icon = ROUTE_ICONS[route.id];
                  const isActive = activeRoute === route.id;

                  return (
                    <li key={route.id}>
                      <button
                        type="button"
                        onClick={() => navigate(route.id)}
                        aria-current={isActive ? 'page' : undefined}
                        title={collapsed ? route.name : undefined}
                        className={cn(
                          'flex w-full items-center rounded-md border text-sm transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                          collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-2.5 py-2 text-left',
                          isActive
                            ? 'border-accent-border bg-accent-soft font-medium text-text-primary'
                            : 'border-transparent bg-transparent text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                        )}
                      >
                        <Icon
                          size={16}
                          strokeWidth={isActive ? 2 : 1.75}
                          className={cn(
                            'shrink-0',
                            isActive ? 'text-accent-secondary' : 'text-text-muted',
                          )}
                          aria-hidden="true"
                        />
                        {!collapsed ? (
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="truncate">{route.name}</span>
                            <span
                              className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-pill',
                                route.status === 'prototype'
                                  ? 'bg-accent-secondary'
                                  : 'bg-text-muted/50',
                              )}
                              aria-hidden="true"
                            />
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </nav>

      {/* Expand button when collapsed */}
      {collapsed ? (
        <div className="flex shrink-0 items-center justify-center border-t border-border-subtle py-2">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            onClick={toggleSidebar}
            aria-label="Expand sidebar"
            title="Expand sidebar"
          >
            <PanelLeftOpen size={15} strokeWidth={1.8} aria-hidden="true" />
          </Button>
        </div>
      ) : null}
    </aside>
  );
}
