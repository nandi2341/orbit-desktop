import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Clock,
  Flame,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { getServices, isRepositoryError } from '../../../services/index.ts';
import type {
  ListeningHeatmapCell,
  ListeningStatsRange,
  ListeningStatsReport,
  ListeningStatsSourceFilter,
} from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatDeltaPercent,
  formatListenedMinutes,
  formatListenedShort,
  formatSessionDuration,
  getHeatmapIntensity,
  getInitials,
  getRangeLabel,
  getSourceFilterLabel,
  HEATMAP_DAY_LABELS,
  HEATMAP_SLOT_LABELS,
  HEATMAP_SLOT_RANGES,
} from '../listeningStatsHelpers.ts';
import { buildArtworkUrl, pluralize } from '../musicHelpers.ts';
import { ListeningStatsShareModal } from './ListeningStatsShareModal.tsx';
import { MusicArtwork } from './MusicArtwork.tsx';

export interface MusicListeningStatsViewProps {
  onBack: () => void;
  /** Optional preloaded report used by deterministic SSR/unit tests. */
  initialReport?: ListeningStatsReport | null;
}

const RANGE_OPTIONS: readonly ListeningStatsRange[] = ['week', 'month', 'all_time'];
const SOURCE_OPTIONS: readonly ListeningStatsSourceFilter[] = ['all', 'local', 'youtube_music'];

const HEATMAP_CELL_CLASSES: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: 'bg-surface-elevated border-border-subtle',
  1: 'bg-accent/20 border-accent-border/40',
  2: 'bg-accent/45 border-accent-border/60',
  3: 'bg-accent/70 border-accent-border',
  4: 'bg-accent border-accent',
};

function sourceBadgeLabel(sourceId: string): string {
  return sourceId === 'youtube_music' ? 'YouTube' : 'Local';
}

function errorText(err: unknown): string {
  if (isRepositoryError(err)) return err.message;
  if (err instanceof Error && err.message.trim().length > 0) return err.message;
  return 'Could not load listening statistics.';
}

export function MusicListeningStatsView({
  onBack,
  initialReport = null,
}: MusicListeningStatsViewProps) {
  const [range, setRange] = useState<ListeningStatsRange>('week');
  const [sourceFilter, setSourceFilter] = useState<ListeningStatsSourceFilter>('all');
  const [report, setReport] = useState<ListeningStatsReport | null>(initialReport);
  const [loading, setLoading] = useState<boolean>(initialReport === null);
  const [error, setError] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [hoveredCell, setHoveredCell] = useState<ListeningHeatmapCell | null>(null);

  const loadStats = useCallback(
    async (targetRange: ListeningStatsRange, targetSource: ListeningStatsSourceFilter) => {
      setLoading(true);
      setError(null);
      try {
        const data = await getServices().listeningStats.getStats(targetRange, targetSource);
        setReport(data);
      } catch (err) {
        setError(errorText(err));
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void loadStats(range, sourceFilter);
  }, [range, sourceFilter, loadStats]);

  const maxHeatmapMs = useMemo(() => {
    if (!report) return 0;
    let max = 0;
    for (const row of report.heatmap) {
      for (const cell of row) {
        if (cell.listenedMs > max) max = cell.listenedMs;
      }
    }
    return max;
  }, [report]);

  const maxGenreMs = useMemo(() => {
    if (!report || report.topGenres.length === 0) return 0;
    return report.topGenres.reduce((acc, g) => Math.max(acc, g.listenedMs), 0);
  }, [report]);

  const hasData = Boolean(
    report && (report.summary.totalListenedMs > 0 || report.topSongs.length > 0),
  );
  const delta = report
    ? formatDeltaPercent(
        report.summary.totalListenedMs,
        report.summary.previousPeriodListenedMs,
      )
    : null;
  const topArtist = report?.topArtists[0] ?? null;

  return (
    <div className="flex flex-col gap-5">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={onBack}>
            <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
            <span>Back</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={!report || !hasData}
            onClick={() => setShareOpen(true)}
          >
            <Share2 size={14} strokeWidth={2} aria-hidden="true" />
            <span>Share</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
              Listening stats
            </h2>
            <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
              {report
                ? `${report.summary.exploredTracks} ${pluralize(report.summary.exploredTracks, 'Track')} · ${report.summary.uniqueArtists} ${pluralize(report.summary.uniqueArtists, 'Artist')} · ${report.summary.uniqueAlbums} ${pluralize(report.summary.uniqueAlbums, 'Album')}`
                : 'Combined listening activity across Local and YouTube Music.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Range segmented control */}
            <div
              role="group"
              aria-label="Time range"
              className="inline-flex rounded-lg border border-border-subtle bg-bg p-1"
            >
              {RANGE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={range === opt}
                  onClick={() => setRange(opt)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    range === opt
                      ? 'bg-accent text-text-on-accent'
                      : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  {getRangeLabel(opt)}
                </button>
              ))}
            </div>

            {/* Source filter segmented control */}
            <div
              role="group"
              aria-label="Source filter"
              className="inline-flex rounded-lg border border-border-subtle bg-bg p-1"
            >
              {SOURCE_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={sourceFilter === opt}
                  onClick={() => setSourceFilter(opt)}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                    sourceFilter === opt
                      ? 'bg-surface-elevated text-text-primary'
                      : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  {opt === 'all' ? 'All' : getSourceFilterLabel(opt)}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Loading State */}
      {loading && !report ? (
        <div
          role="status"
          className="flex min-h-[240px] items-center justify-center rounded-lg border border-border-subtle bg-bg/40 text-sm text-text-muted"
        >
          Loading listening stats...
        </div>
      ) : null}

      {/* Error State */}
      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-xs text-danger"
        >
          <span className="flex items-center gap-2">
            <AlertCircle size={15} strokeWidth={2} aria-hidden="true" />
            <span>{error}</span>
          </span>
          <Button variant="secondary" size="sm" onClick={() => void loadStats(range, sourceFilter)}>
            <RefreshCw size={13} strokeWidth={2} aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </div>
      ) : null}

      {/* Empty State */}
      {!loading && !error && report && !hasData ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border-subtle bg-bg/40 px-6 py-12 text-center">
          <BarChart3 size={28} strokeWidth={1.6} className="text-text-muted" aria-hidden="true" />
          <div className="max-w-sm">
            <h3 className="m-0 text-sm font-semibold text-text-primary">
              No listening history for {getRangeLabel(range).toLowerCase()}
            </h3>
            <p className="mt-1 mb-0 text-xs text-text-secondary">
              Play a Local or YouTube Music track for at least 10 seconds to record your first
              listening event, or switch the range and source filters above.
            </p>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      {report && hasData ? (
        <div className={cn('flex flex-col gap-5', loading && 'opacity-75')}>
          {/* Hero Total Listening + Highlights */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section
              aria-labelledby="stats-total-heading"
              className="flex flex-col justify-between gap-4 rounded-xl border border-border-subtle bg-bg/50 p-5"
            >
              <div>
                <h3
                  id="stats-total-heading"
                  className="m-0 text-xs font-semibold uppercase tracking-[0.06em] text-text-secondary"
                >
                  Total listening
                </h3>
                <div className="mt-2 flex flex-wrap items-baseline gap-3">
                  <span className="text-3xl font-bold tracking-[-0.02em] text-text-primary tabular-nums">
                    {formatListenedShort(report.summary.totalListenedMs)}
                  </span>
                  <span className="text-sm text-text-secondary tabular-nums">
                    {formatListenedMinutes(report.summary.totalListenedMs)}
                  </span>
                </div>
                {delta ? (
                  <p
                    className={cn(
                      'mt-2 mb-0 text-xs font-medium tabular-nums',
                      delta.direction === 'up'
                        ? 'text-ready'
                        : delta.direction === 'down'
                          ? 'text-danger'
                          : 'text-text-muted',
                    )}
                  >
                    {delta.label}
                  </p>
                ) : null}
              </div>

              <div className="grid grid-cols-3 gap-3 border-t border-border-subtle pt-3.5">
                <div>
                  <div className="text-[11px] font-medium text-text-muted">Plays</div>
                  <div className="mt-0.5 text-lg font-semibold text-text-primary tabular-nums">
                    {report.summary.totalPlays}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-text-muted">Source</div>
                  <div className="mt-0.5 truncate text-sm font-semibold text-text-primary">
                    {getSourceFilterLabel(sourceFilter)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-medium text-text-muted">Range</div>
                  <div className="mt-0.5 text-sm font-semibold text-text-primary">
                    {getRangeLabel(range)}
                  </div>
                </div>
              </div>
            </section>

            {/* Right highlight stack: Streak & Top Artist */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
              <section
                aria-labelledby="stats-streak-heading"
                className="flex items-center justify-between gap-4 rounded-xl border border-border-subtle bg-bg/50 p-4"
              >
                <div className="min-w-0">
                  <h3
                    id="stats-streak-heading"
                    className="m-0 flex items-center gap-1.5 text-xs font-semibold text-text-muted"
                  >
                    <Flame size={13} strokeWidth={2} className="text-accent" aria-hidden="true" />
                    <span>Streak</span>
                  </h3>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-bold text-text-primary tabular-nums">
                      {report.summary.currentStreakDays}
                    </span>
                    <span className="text-xs text-text-secondary">
                      {pluralize(report.summary.currentStreakDays, 'day')} in a row
                    </span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-text-muted">Longest</div>
                  <div className="text-sm font-semibold text-text-primary tabular-nums">
                    {report.summary.longestStreakDays} {pluralize(report.summary.longestStreakDays, 'day')}
                  </div>
                </div>
              </section>

              <section
                aria-labelledby="stats-top-artist-heading"
                className="flex items-center gap-3.5 rounded-xl border border-border-subtle bg-bg/50 p-4"
              >
                {topArtist ? (
                  <>
                    {buildArtworkUrl(topArtist.artworkCacheKey) ? (
                      <MusicArtwork
                        cacheKey={topArtist.artworkCacheKey}
                        alt={`${topArtist.artist} artwork`}
                        size="lg"
                        variant="album"
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-elevated text-sm font-semibold text-text-secondary"
                      >
                        {getInitials(topArtist.artist)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3
                        id="stats-top-artist-heading"
                        className="m-0 text-xs font-semibold text-text-muted"
                      >
                        Top artist
                      </h3>
                      <div className="mt-0.5 truncate text-base font-semibold text-text-primary">
                        {topArtist.artist}
                      </div>
                      <div className="text-xs text-text-secondary tabular-nums">
                        {topArtist.plays} {pluralize(topArtist.plays, 'play')} ·{' '}
                        {formatListenedShort(topArtist.listenedMs)}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="text-xs text-text-muted">No artist data yet.</div>
                )}
              </section>
            </div>
          </div>

          {/* Sessions */}
          <section
            aria-labelledby="stats-sessions-heading"
            className="rounded-xl border border-border-subtle bg-bg/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <Clock size={15} strokeWidth={2} className="text-accent" aria-hidden="true" />
                <h3
                  id="stats-sessions-heading"
                  className="m-0 text-sm font-semibold text-text-primary"
                >
                  Sessions
                </h3>
                <span className="text-xs text-text-muted">
                  Grouped within 30 min gaps
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <div className="text-[11px] text-text-muted">Total</div>
                  <div className="text-base font-semibold text-text-primary tabular-nums">
                    {report.sessions.totalSessions}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-text-muted">Avg length</div>
                  <div className="text-base font-semibold text-text-primary tabular-nums">
                    {formatSessionDuration(report.sessions.avgSessionMs)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-text-muted">Longest</div>
                  <div className="text-base font-semibold text-text-primary tabular-nums">
                    {formatSessionDuration(report.sessions.longestSessionMs)}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Heatmap: When you listen (7x6) */}
          <section
            aria-labelledby="stats-heatmap-heading"
            className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg/50 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="stats-heatmap-heading"
                className="m-0 text-sm font-semibold text-text-primary"
              >
                When you listen
              </h3>
              <div className="min-h-[1.25rem] text-xs text-text-secondary tabular-nums">
                {hoveredCell ? (
                  <span>
                    {HEATMAP_DAY_LABELS[hoveredCell.day]} · {HEATMAP_SLOT_LABELS[hoveredCell.slot]}{' '}
                    ({HEATMAP_SLOT_RANGES[hoveredCell.slot]}):{' '}
                    {formatListenedMinutes(hoveredCell.listenedMs)} · {hoveredCell.plays}{' '}
                    {pluralize(hoveredCell.plays, 'play')}
                  </span>
                ) : (
                  <span className="text-text-muted">Hover or focus a cell for details</span>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <div className="grid min-w-[440px] grid-cols-[52px_repeat(6,minmax(0,1fr))] gap-1.5">
                <div aria-hidden="true" />
                {HEATMAP_SLOT_LABELS.map((slotLabel, idx) => (
                  <div
                    key={slotLabel}
                    className="text-center text-[11px] font-medium text-text-muted"
                  >
                    <div>{slotLabel}</div>
                    <div className="text-[10px] tabular-nums">{HEATMAP_SLOT_RANGES[idx]}</div>
                  </div>
                ))}

                {HEATMAP_DAY_LABELS.map((dayLabel, dayIdx) => {
                  const row = report.heatmap[dayIdx] ?? [];
                  return (
                    <div key={dayLabel} className="contents">
                      <div className="flex items-center text-xs font-medium text-text-secondary">
                        {dayLabel}
                      </div>
                      {HEATMAP_SLOT_LABELS.map((slotLabel, slotIdx) => {
                        const cell: ListeningHeatmapCell = row[slotIdx] ?? {
                          day: dayIdx,
                          slot: slotIdx,
                          listenedMs: 0,
                          plays: 0,
                        };
                        const level = getHeatmapIntensity(cell.listenedMs, maxHeatmapMs);
                        const label = `${dayLabel} ${slotLabel} (${HEATMAP_SLOT_RANGES[slotIdx]}): ${formatListenedMinutes(cell.listenedMs)}, ${cell.plays} ${pluralize(cell.plays, 'play')}`;
                        return (
                          <button
                            key={`${dayIdx}-${slotIdx}`}
                            type="button"
                            aria-label={label}
                            title={label}
                            onMouseEnter={() => setHoveredCell(cell)}
                            onMouseLeave={() => setHoveredCell(null)}
                            onFocus={() => setHoveredCell(cell)}
                            onBlur={() => setHoveredCell(null)}
                            className={cn(
                              'h-8 w-full rounded-sm border transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                              HEATMAP_CELL_CLASSES[level],
                            )}
                          />
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-1.5 text-[11px] text-text-muted">
              <span>Less</span>
              {([0, 1, 2, 3, 4] as const).map((level) => (
                <span
                  key={level}
                  aria-hidden="true"
                  className={cn('h-3 w-3 rounded-[3px] border', HEATMAP_CELL_CLASSES[level])}
                />
              ))}
              <span>More</span>
            </div>
          </section>

          {/* Top Songs (1-10) */}
          {report.topSongs.length > 0 ? (
            <section aria-labelledby="stats-top-songs-heading" className="flex flex-col gap-2.5">
              <h3
                id="stats-top-songs-heading"
                className="m-0 text-sm font-semibold text-text-primary"
              >
                Top songs
              </h3>
              <ol className="m-0 flex list-none flex-col gap-1 p-0">
                {report.topSongs.map((song, idx) => (
                  <li
                    key={`${song.trackId ?? song.title}-${idx}`}
                    className="flex items-center gap-3 rounded-lg border border-border-subtle bg-bg/40 px-3 py-2"
                  >
                    <span
                      className={cn(
                        'w-5 shrink-0 text-center text-xs font-semibold tabular-nums',
                        idx === 0 ? 'text-accent' : 'text-text-muted',
                      )}
                    >
                      {idx + 1}
                    </span>
                    <MusicArtwork
                      cacheKey={song.artworkCacheKey}
                      alt={`${song.title} artwork`}
                      size="sm"
                      variant="track"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-semibold text-text-primary">
                        {song.title}
                      </div>
                      <div className="truncate text-xs text-text-secondary">
                        {song.artist || 'Unknown artist'}
                      </div>
                    </div>
                    <Badge tone={song.sourceId === 'youtube_music' ? 'accent' : 'neutral'}>
                      {sourceBadgeLabel(song.sourceId)}
                    </Badge>
                    <div className="shrink-0 text-right text-xs text-text-secondary tabular-nums">
                      <div className="font-semibold text-text-primary">
                        {song.plays} {pluralize(song.plays, 'play')}
                      </div>
                      <div className="text-[11px] text-text-muted">
                        {formatListenedShort(song.listenedMs)}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {/* Top Albums (hidden when empty) */}
          {report.topAlbums.length > 0 ? (
            <section aria-labelledby="stats-top-albums-heading" className="flex flex-col gap-3">
              <h3
                id="stats-top-albums-heading"
                className="m-0 text-sm font-semibold text-text-primary"
              >
                Top albums
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {report.topAlbums.map((album, idx) => (
                  <div
                    key={`${album.album}-${idx}`}
                    className="flex flex-col gap-2 rounded-lg border border-border-subtle bg-bg/40 p-2.5"
                  >
                    <MusicArtwork
                      cacheKey={album.artworkCacheKey}
                      alt={`${album.album} album cover`}
                      size="card"
                      variant="album"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-[13px] font-semibold text-text-primary">
                        {album.album}
                      </div>
                      <div className="truncate text-xs text-text-secondary">
                        {album.artist || 'Unknown artist'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-text-muted tabular-nums">
                        {album.plays} {pluralize(album.plays, 'play')}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Top Genres (hidden when empty) */}
          {report.topGenres.length > 0 ? (
            <section
              aria-labelledby="stats-top-genres-heading"
              className="flex flex-col gap-3 rounded-xl border border-border-subtle bg-bg/50 p-4"
            >
              <h3
                id="stats-top-genres-heading"
                className="m-0 text-sm font-semibold text-text-primary"
              >
                Top genres
              </h3>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {report.topGenres.map((genre) => {
                  const pct =
                    maxGenreMs > 0 ? Math.max(4, Math.round((genre.listenedMs / maxGenreMs) * 100)) : 0;
                  return (
                    <li key={genre.genre} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-text-primary">{genre.genre}</span>
                        <span className="text-text-muted tabular-nums">
                          {genre.plays} {pluralize(genre.plays, 'play')} ·{' '}
                          {formatListenedShort(genre.listenedMs)}
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-pill bg-surface-elevated">
                        <div
                          className="h-full rounded-pill bg-accent"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      ) : null}

      {report ? (
        <ListeningStatsShareModal
          open={shareOpen}
          report={report}
          onClose={() => setShareOpen(false)}
        />
      ) : null}
    </div>
  );
}
