import {
  AlignLeft,
  Disc3,
  HardDrive,
  Home,
  Library,
  ListMusic,
  ListVideo,
  PanelLeftClose,
  PanelLeftOpen,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { MusicViewKey } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { MUSIC_SUB_NAV_ITEMS } from '../musicHelpers.ts';

export interface MusicSubNavProps {
  activeSubView: MusicViewKey;
  activeSourceLabel: string;
  queueCount: number;
  hasActiveOverlay?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onSelect: (view: MusicViewKey) => void;
}

const VIEW_ICONS: Record<MusicViewKey, LucideIcon> = {
  home: Home,
  library: Library,
  albums: Disc3,
  artists: Users,
  playlists: ListMusic,
  queue: ListVideo,
  lyrics: AlignLeft,
  sources: HardDrive,
};

/**
 * Left sub-navigation rail inside the Music Workspace container, aligned with
 * `music-home.jpg` and `music-library.jpg`. All eight Music sub-views are active
 * destinations with no placeholder links (R-24, R-26, M.7.5).
 */
export function MusicSubNav({
  activeSubView,
  activeSourceLabel,
  queueCount,
  hasActiveOverlay = false,
  collapsed = false,
  onToggleCollapse,
  onSelect,
}: MusicSubNavProps) {
  const primaryItems = MUSIC_SUB_NAV_ITEMS.filter((item) => item.section === 'primary');
  const footerItems = MUSIC_SUB_NAV_ITEMS.filter((item) => item.section === 'footer');

  return (
    <nav
      aria-label="Music workspace sections"
      className={cn(
        'flex shrink-0 flex-col justify-between border-b border-border-subtle bg-bg/40 transition-[width] duration-[var(--duration-normal)] md:border-r md:border-b-0',
        collapsed ? 'p-2 md:w-[60px]' : 'p-3 md:w-[216px]',
      )}
    >
      <div className="flex flex-col gap-3">
        {/* Active source label & collapse control matching global ORBIT sidebar */}
        <div
          className={cn(
            'flex items-center gap-1.5',
            collapsed ? 'justify-center' : 'justify-between',
          )}
        >
          <button
            type="button"
            onClick={() => onSelect('sources')}
            title={`${activeSourceLabel} (open Music sources)`}
            aria-label={`${activeSourceLabel}: open Music sources`}
            className={cn(
              'flex min-w-0 cursor-pointer items-center rounded-md border border-border-subtle bg-surface text-xs font-medium text-text-primary transition-colors hover:border-accent-border hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
              collapsed ? 'h-8 w-8 justify-center p-0' : 'flex-1 gap-2 px-3 py-2',
            )}
          >
            <HardDrive
              size={14}
              strokeWidth={1.85}
              className="shrink-0 text-accent"
              aria-hidden="true"
            />
            {!collapsed ? <span className="truncate">{activeSourceLabel}</span> : null}
          </button>

          {!collapsed && onToggleCollapse ? (
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={onToggleCollapse}
              aria-label="Collapse music sidebar"
              title="Collapse music sidebar"
              className="hidden h-8 w-8 shrink-0 md:inline-flex"
            >
              <PanelLeftClose size={15} strokeWidth={1.8} aria-hidden="true" />
            </Button>
          ) : null}
        </div>

        <ul className="m-0 flex list-none flex-row gap-1 overflow-x-auto p-0 md:flex-col md:overflow-visible">
          {primaryItems.map((item) => {
            const Icon = VIEW_ICONS[item.key];
            const isActive = !hasActiveOverlay && activeSubView === item.key;
            const tooltip =
              collapsed && item.key === 'queue' && queueCount > 0
                ? `${item.label} (${queueCount})`
                : collapsed
                  ? item.label
                  : undefined;
            return (
              <li key={item.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={collapsed ? item.label : undefined}
                  title={tooltip}
                  className={cn(
                    'relative flex w-full items-center rounded-md border text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                    collapsed
                      ? 'justify-center px-0 py-2'
                      : 'justify-between gap-2 px-3 py-2 text-left',
                    isActive
                      ? 'border-accent-border bg-accent-soft font-semibold text-text-primary'
                      : 'border-transparent font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <span
                    className={cn(
                      'flex min-w-0 items-center',
                      collapsed ? 'justify-center' : 'gap-2.5',
                    )}
                  >
                    <Icon
                      size={15}
                      strokeWidth={isActive ? 2.1 : 1.8}
                      className={cn('shrink-0', isActive ? 'text-accent' : 'text-text-muted')}
                      aria-hidden="true"
                    />
                    {!collapsed ? (
                      <span className="truncate whitespace-nowrap">{item.label}</span>
                    ) : null}
                  </span>

                  {!collapsed && item.key === 'queue' && queueCount > 0 ? (
                    <span className="shrink-0 text-[11px] font-medium text-text-muted tabular-nums">
                      {queueCount}
                    </span>
                  ) : collapsed && item.key === 'queue' && queueCount > 0 ? (
                    <span
                      className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-pill bg-accent"
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="mt-2 flex flex-row gap-1 border-t border-border-subtle pt-2 md:mt-3 md:flex-col md:pt-3">
        {footerItems.map((item) => {
          const Icon = VIEW_ICONS[item.key];
          const isActive = !hasActiveOverlay && activeSubView === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={isActive ? 'page' : undefined}
              aria-label={collapsed ? item.label : undefined}
              title={collapsed ? item.label : undefined}
              className={cn(
                'flex w-full items-center rounded-md border text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-3 py-2 text-left',
                isActive
                  ? 'border-accent-border bg-accent-soft font-semibold text-text-primary'
                  : 'border-transparent font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary',
              )}
            >
              <Icon
                size={15}
                strokeWidth={isActive ? 2.1 : 1.8}
                className={cn('shrink-0', isActive ? 'text-accent' : 'text-text-muted')}
                aria-hidden="true"
              />
              {!collapsed ? <span className="truncate">{item.label}</span> : null}
            </button>
          );
        })}

        {collapsed && onToggleCollapse ? (
          <div className="hidden justify-center pt-1 md:flex">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              onClick={onToggleCollapse}
              aria-label="Expand music sidebar"
              title="Expand music sidebar"
              className="h-8 w-8"
            >
              <PanelLeftOpen size={15} strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>
    </nav>
  );
}
