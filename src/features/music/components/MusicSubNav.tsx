import {
  AlignLeft,
  Disc3,
  HardDrive,
  Home,
  Library,
  ListMusic,
  ListVideo,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { MusicViewKey } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import { MUSIC_SUB_NAV_ITEMS } from '../musicHelpers.ts';

export interface MusicSubNavProps {
  activeSubView: MusicViewKey;
  activeSourceLabel: string;
  queueCount: number;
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
  onSelect,
}: MusicSubNavProps) {
  const primaryItems = MUSIC_SUB_NAV_ITEMS.filter((item) => item.section === 'primary');
  const footerItems = MUSIC_SUB_NAV_ITEMS.filter((item) => item.section === 'footer');

  return (
    <nav
      aria-label="Music workspace sections"
      className="flex shrink-0 flex-col justify-between border-b border-border-subtle bg-bg/40 p-3 md:w-[216px] md:border-r md:border-b-0"
    >
      <div className="flex flex-col gap-3">
        {/* Active source label (switch active source inside Sources) */}
        <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-text-primary">
          <HardDrive size={14} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <span className="truncate">{activeSourceLabel}</span>
        </div>

        <ul className="m-0 flex list-none flex-row gap-1 overflow-x-auto p-0 md:flex-col md:overflow-visible">
          {primaryItems.map((item) => {
            const Icon = VIEW_ICONS[item.key];
            const isActive = activeSubView === item.key;
            return (
              <li key={item.key} className="shrink-0">
                <button
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                    isActive
                      ? 'border-accent-border bg-accent-soft font-semibold text-text-primary'
                      : 'border-transparent font-medium text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      size={15}
                      strokeWidth={isActive ? 2.1 : 1.8}
                      className={cn('shrink-0', isActive ? 'text-accent' : 'text-text-muted')}
                      aria-hidden="true"
                    />
                    <span className="truncate whitespace-nowrap">{item.label}</span>
                  </span>

                  {item.key === 'queue' && queueCount > 0 ? (
                    <span className="shrink-0 text-[11px] font-medium text-text-muted tabular-nums">
                      {queueCount}
                    </span>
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
          const isActive = activeSubView === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-[13px] transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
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
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
