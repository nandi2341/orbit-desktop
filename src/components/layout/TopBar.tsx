import { Moon, Sun } from 'lucide-react';
import { getRouteMeta } from '../../app/routes.ts';
import { OrbitBar } from '../../features/orbit-bar';
import { useAppStore } from '../../stores/appStore.ts';
import { useThemeStore } from '../../stores/themeStore.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { ROUTE_ICONS } from './routeIcons.tsx';

export function TopBar() {
  const activeRoute = useAppStore((state) => state.activeRoute);
  const mode = useThemeStore((state) => state.mode);
  const toggleMode = useThemeStore((state) => state.toggleMode);

  const meta = getRouteMeta(activeRoute);
  const Icon = ROUTE_ICONS[activeRoute];
  const isDark = mode === 'dark';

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
        <OrbitBar />
      </div>

      <div className="flex shrink-0 items-center gap-2 justify-self-end">
        <Badge
          tone={meta.status === 'prototype' ? 'secondary' : 'neutral'}
          className="hidden lg:inline-flex"
        >
          {meta.status === 'prototype' ? 'Approved Prototype' : 'Planned Module'}
        </Badge>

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
