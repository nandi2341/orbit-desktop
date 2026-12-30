import { useState } from 'react';
import {
  ArrowUpRight,
  Heart,
  Music,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { Button, Card } from '../../../components/ui/index.ts';
import { useAppStore } from '../../../stores/appStore.ts';
import { cn } from '../../../utils/cn.ts';
import { clampPercent, DASHBOARD_PREVIEW_TRACK } from '../dashboardPreviewData.ts';

export function NowPlayingPanel() {
  const navigate = useAppStore((state) => state.navigate);
  // Presentational UI toggles only — no audio engine (Phase 2 preview).
  const [liked, setLiked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);

  const progress = clampPercent(DASHBOARD_PREVIEW_TRACK.progressPercent);

  return (
    <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Music size={16} strokeWidth={1.85} className="shrink-0 text-accent" aria-hidden="true" />
          <h3 className="truncate text-[15px] font-semibold text-text-primary">Now Playing</h3>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => navigate('music')}
          aria-label="Open Music workspace"
          title="Open Music (Phase 6)"
          className="h-7 w-7"
        >
          <ArrowUpRight size={15} strokeWidth={1.9} aria-hidden="true" />
        </Button>
      </div>

      {/* Track metadata + pure CSS placeholder artwork (zero external URLs) */}
      <div className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-md border border-accent-secondary-border text-text-on-accent"
          style={{
            backgroundImage:
              'linear-gradient(135deg, var(--color-accent) 0%, var(--color-accent-secondary) 55%, var(--color-surface-elevated) 100%)',
          }}
        >
          <Music size={18} strokeWidth={2} />
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-text-primary">
            {DASHBOARD_PREVIEW_TRACK.title}
          </div>
          <div className="truncate text-xs text-text-secondary">
            {DASHBOARD_PREVIEW_TRACK.artist}
          </div>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setLiked((prev) => !prev)}
          aria-pressed={liked}
          aria-label={liked ? 'Remove from favorites (preview)' : 'Add to favorites (preview)'}
          className={cn('h-7 w-7', liked && 'text-danger')}
        >
          <Heart
            size={15}
            strokeWidth={1.9}
            fill={liked ? 'currentColor' : 'none'}
            aria-hidden="true"
          />
        </Button>
      </div>

      {/* Static progress bar */}
      <div className="flex flex-col gap-1.5">
        <div
          className="relative h-1.5 w-full rounded-pill bg-surface-elevated"
          role="progressbar"
          aria-label="Preview track progress"
          aria-valuenow={progress}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="h-full rounded-pill bg-accent-secondary"
            style={{ width: `${progress}%` }}
          />
          <span
            aria-hidden="true"
            className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-pill border border-bg bg-accent-secondary"
            style={{ left: `${progress}%` }}
          />
        </div>
        <div className="flex items-center justify-between text-[10px] text-text-muted tabular-nums">
          <span>{DASHBOARD_PREVIEW_TRACK.elapsedLabel}</span>
          <span>{DASHBOARD_PREVIEW_TRACK.durationLabel}</span>
        </div>
      </div>

      {/* Transport controls (presentational state only) */}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setShuffle((prev) => !prev)}
          aria-pressed={shuffle}
          aria-label="Toggle shuffle (preview)"
          className={cn('h-7 w-7', shuffle && 'text-accent-secondary')}
        >
          <Shuffle size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>

        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Previous track (placeholder)"
            title="Playback controls — placeholder (Phase 6)"
            className="h-7 w-7"
          >
            <SkipBack size={15} strokeWidth={1.9} aria-hidden="true" />
          </Button>

          <Button
            variant="primary"
            size="md"
            iconOnly
            onClick={() => setPlaying((prev) => !prev)}
            aria-pressed={playing}
            aria-label={playing ? 'Pause preview' : 'Play preview'}
            title="Toggle play state — UI preview only"
            className="h-9 w-9 rounded-pill"
          >
            {playing ? (
              <Pause size={16} strokeWidth={2.2} aria-hidden="true" />
            ) : (
              <Play size={16} strokeWidth={2.2} className="translate-x-[1px]" aria-hidden="true" />
            )}
          </Button>

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Next track (placeholder)"
            title="Playback controls — placeholder (Phase 6)"
            className="h-7 w-7"
          >
            <SkipForward size={15} strokeWidth={1.9} aria-hidden="true" />
          </Button>
        </div>

        <Button
          variant="ghost"
          size="sm"
          iconOnly
          onClick={() => setRepeat((prev) => !prev)}
          aria-pressed={repeat}
          aria-label="Toggle repeat (preview)"
          className={cn('h-7 w-7', repeat && 'text-accent-secondary')}
        >
          <Repeat size={14} strokeWidth={1.85} aria-hidden="true" />
        </Button>
      </div>
    </Card>
  );
}
