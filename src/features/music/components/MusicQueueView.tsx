import {
  ArrowDown,
  ArrowUp,
  History,
  ListVideo,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { usePlaybackStore } from '../../../stores/playbackStore.ts';
import type { QueueItem, QueueLane, RepeatMode } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatDurationMs,
  formatPlaybackStateLabel,
  moveItem,
  pluralize,
} from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

function nextRepeatMode(current: RepeatMode): RepeatMode {
  if (current === 'off') return 'all';
  if (current === 'all') return 'one';
  return 'off';
}

function repeatText(mode: RepeatMode): string {
  if (mode === 'one') return 'Repeat One';
  if (mode === 'all') return 'Repeat All';
  return 'Repeat Off';
}

function QueueLaneList({
  lane,
  items,
  currentQueueItemId,
  onPlayItem,
  onReorder,
  onRemove,
}: {
  lane: QueueLane;
  items: readonly QueueItem[];
  currentQueueItemId: string | null;
  onPlayItem: (item: QueueItem) => void;
  onReorder: (lane: QueueLane, orderedIds: string[]) => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1" role="list" aria-label={lane === 'priority' ? 'Priority queue' : 'Regular queue'}>
      {items.map((item, idx) => {
        const playable = item.availability === 'ready' && Boolean(item.trackId);
        const isCurrent = item.id === currentQueueItemId;
        return (
          <div
            key={item.id}
            role="listitem"
            className={cn(
              'flex items-center justify-between gap-3 rounded-lg border px-3 py-2',
              isCurrent
                ? 'border-accent-border bg-accent-soft'
                : 'border-transparent hover:border-border-subtle hover:bg-surface-hover',
            )}
          >
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <span className="w-5 shrink-0 text-right text-xs text-text-muted tabular-nums">
                {idx + 1}
              </span>
              <button
                type="button"
                disabled={!playable}
                onClick={() => onPlayItem(item)}
                aria-label={playable ? `Play ${item.snapshotTitle}` : `${item.snapshotTitle} (${item.availability})`}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-text-secondary hover:bg-surface-elevated hover:text-text-primary disabled:opacity-40"
              >
                <Play size={13} strokeWidth={2.1} aria-hidden="true" />
              </button>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      'truncate text-[13px] font-semibold',
                      isCurrent
                        ? 'text-accent'
                        : item.playedInCycle
                          ? 'text-text-muted'
                          : 'text-text-primary',
                    )}
                  >
                    {item.snapshotTitle}
                  </span>
                  {item.availability !== 'ready' ? (
                    <Badge tone={item.availability === 'missing' ? 'danger' : 'warning'}>
                      {item.availability}
                    </Badge>
                  ) : null}
                  {item.playedInCycle ? (
                    <Badge tone="neutral">Played</Badge>
                  ) : null}
                </div>
                <div className="truncate text-xs text-text-secondary">
                  {item.snapshotArtist || 'Unknown artist'}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <span className="w-11 text-right text-xs text-text-muted tabular-nums">
                {formatDurationMs(item.snapshotDurationMs)}
              </span>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                disabled={idx === 0}
                onClick={() => onReorder(lane, moveItem(items, idx, -1).map((i) => i.id))}
                aria-label={`Move ${item.snapshotTitle} up`}
                className="h-7 w-7"
              >
                <ArrowUp size={13} strokeWidth={2} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                disabled={idx === items.length - 1}
                onClick={() => onReorder(lane, moveItem(items, idx, 1).map((i) => i.id))}
                aria-label={`Move ${item.snapshotTitle} down`}
                className="h-7 w-7"
              >
                <ArrowDown size={13} strokeWidth={2} aria-hidden="true" />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                iconOnly
                onClick={() => onRemove(item.id)}
                aria-label={`Remove ${item.snapshotTitle} from queue`}
                className="h-7 w-7 hover:text-danger"
              >
                <X size={13} strokeWidth={2} aria-hidden="true" />
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Queue & Navigation History view aligned with `music-queue.jpg`, upgraded to
 * separate Priority Queue (Play Next, FIFO) from Regular Queue (Shuffle/Original).
 * Does NOT subscribe to `positionMs` so 4 Hz ticks never re-render this view.
 */
export function MusicQueueView() {
  const queue = usePlaybackStore((s) => s.queue);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const deviceDisconnected = usePlaybackStore((s) => s.audio.deviceDisconnected);
  const artwork = usePlaybackStore((s) => s.currentTrackArtwork);
  const navigationHistory = usePlaybackStore((s) => s.navigationHistory);

  const selectTrack = usePlaybackStore((s) => s.selectTrack);
  const removeQueueItem = usePlaybackStore((s) => s.removeQueueItem);
  const reorderQueue = usePlaybackStore((s) => s.reorderQueue);
  const clearQueue = usePlaybackStore((s) => s.clearQueue);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);

  const shuffleEnabled = queue?.shuffleEnabled ?? false;
  const repeatMode = queue?.repeatMode ?? 'off';
  const priorityItems = queue?.priorityItems ?? [];
  const regularItems = queue?.regularItems ?? [];
  const hasCurrent = Boolean(queue?.currentTrackId || queue?.currentSnapshotTitle);
  const totalQueued = priorityItems.length + regularItems.length;
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;

  function handlePlayQueueItem(item: QueueItem) {
    if (!item.trackId) return;
    void selectTrack(item.trackId, {
      queueItemId: item.id,
      filePath: item.filePathSnapshot,
      startPlaying: true,
    });
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header & mode controls */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">Queue</h2>
          <p className="mt-1 mb-0 text-xs text-text-secondary tabular-nums">
            {totalQueued} {pluralize(totalQueued, 'item')} queued
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={shuffleEnabled ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => void setShuffle(!shuffleEnabled)}
            aria-pressed={shuffleEnabled}
          >
            <Shuffle size={13} strokeWidth={2} aria-hidden="true" />
            <span>{shuffleEnabled ? 'Shuffle On' : 'Shuffle Off'}</span>
          </Button>
          <Button
            variant={repeatMode !== 'off' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => void setRepeat(nextRepeatMode(repeatMode))}
            aria-pressed={repeatMode !== 'off'}
          >
            <RepeatIcon size={13} strokeWidth={2} aria-hidden="true" />
            <span>{repeatText(repeatMode)}</span>
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={totalQueued === 0}
            onClick={() => void clearQueue()}
          >
            <Trash2 size={13} strokeWidth={2} aria-hidden="true" />
            <span>Clear queue</span>
          </Button>
        </div>
      </div>

      {/* Now Playing */}
      <section aria-labelledby="queue-now-playing-heading" className="flex flex-col gap-2">
        <h3 id="queue-now-playing-heading" className="m-0 text-sm font-semibold text-text-primary">
          Now Playing
        </h3>
        {hasCurrent ? (
          <div className="flex items-center gap-3 rounded-lg border border-accent-border bg-accent-soft p-3">
            <MusicArtwork
              src={artwork?.isPlaceholder ? null : artwork?.protocolUrl}
              alt={`${queue?.currentSnapshotTitle ?? 'Current track'} artwork`}
              size="md"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-accent">
                {queue?.currentSnapshotTitle ?? 'Untitled'}
              </div>
              <div className="truncate text-xs text-text-secondary">
                {queue?.currentSnapshotArtist || 'Unknown artist'} ·{' '}
                {formatPlaybackStateLabel(audioState, deviceDisconnected)}
              </div>
            </div>
            <span className="shrink-0 text-xs text-text-muted tabular-nums">
              {formatDurationMs(queue?.currentSnapshotDurationMs)}
            </span>
          </div>
        ) : (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-4 py-5 text-xs text-text-secondary">
            Nothing is currently loaded. Play a track from Home, Library, Albums, Artists, or Playlists.
          </div>
        )}
      </section>

      {/* Priority Queue (FIFO, shuffle-immune) */}
      <section aria-labelledby="queue-priority-heading" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="queue-priority-heading" className="m-0 text-sm font-semibold text-text-primary">
              Priority Queue ({priorityItems.length})
            </h3>
            <p className="m-0 text-[11px] text-text-muted">
              Play Next items play FIFO before Regular Queue and are unaffected by shuffle.
            </p>
          </div>
          {priorityItems.length > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => void clearQueue('priority')}>
              Clear priority
            </Button>
          ) : null}
        </div>
        {priorityItems.length === 0 ? (
          <div className="rounded-lg border border-border-subtle bg-bg/40 px-4 py-4 text-xs text-text-secondary">
            No Play Next items queued.
          </div>
        ) : (
          <QueueLaneList
            lane="priority"
            items={priorityItems}
            currentQueueItemId={queue?.currentQueueItemId ?? null}
            onPlayItem={handlePlayQueueItem}
            onReorder={(lane, ids) => void reorderQueue(lane, ids)}
            onRemove={(id) => void removeQueueItem(id)}
          />
        )}
      </section>

      {/* Regular Queue (shuffle-aware) */}
      <section aria-labelledby="queue-regular-heading" className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="queue-regular-heading" className="m-0 text-sm font-semibold text-text-primary">
              Regular Queue ({regularItems.length})
            </h3>
            <p className="m-0 text-[11px] text-text-muted">
              {shuffleEnabled ? 'Active shuffle order' : 'Original source order'}
              {repeatMode === 'all' ? ' · Repeat All active' : ''}
            </p>
          </div>
          {regularItems.length > 0 ? (
            <Button variant="ghost" size="sm" onClick={() => void clearQueue('regular')}>
              Clear regular
            </Button>
          ) : null}
        </div>
        {regularItems.length === 0 ? (
          <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-bg/40 px-4 py-5 text-xs text-text-secondary">
            <ListVideo size={15} strokeWidth={1.8} className="text-text-muted" aria-hidden="true" />
            <span>Regular Queue is empty. Add tracks from your library to build a session.</span>
          </div>
        ) : (
          <QueueLaneList
            lane="regular"
            items={regularItems}
            currentQueueItemId={queue?.currentQueueItemId ?? null}
            onPlayItem={handlePlayQueueItem}
            onReorder={(lane, ids) => void reorderQueue(lane, ids)}
            onRemove={(id) => void removeQueueItem(id)}
          />
        )}
      </section>

      {/* Navigation History */}
      <section aria-labelledby="queue-history-heading" className="flex flex-col gap-2 border-t border-border-subtle pt-4">
        <div className="flex items-center gap-2">
          <History size={15} strokeWidth={1.85} className="text-text-muted" aria-hidden="true" />
          <h3 id="queue-history-heading" className="m-0 text-sm font-semibold text-text-primary">
            Navigation History ({navigationHistory.length})
          </h3>
        </div>
        {navigationHistory.length === 0 ? (
          <p className="m-0 text-xs text-text-secondary">
            No navigation history recorded yet.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Navigation history">
            {[...navigationHistory].reverse().slice(0, 20).map((entry) => {
              const isPointer = entry.id === queue?.historyPointerId;
              const playable = entry.availability === 'ready' && Boolean(entry.trackId);
              return (
                <li
                  key={entry.id}
                  className={cn(
                    'flex items-center justify-between gap-3 rounded-md border px-3 py-1.5 text-xs',
                    isPointer
                      ? 'border-accent-border bg-accent-soft/60'
                      : 'border-transparent hover:bg-surface-hover',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-text-primary">
                      {entry.snapshotTitle}
                    </span>
                    <span className="truncate text-text-muted">
                      {entry.snapshotArtist || 'Unknown artist'}
                    </span>
                    {isPointer ? <Badge tone="accent">Current</Badge> : null}
                    {entry.availability !== 'ready' ? (
                      <Badge tone={entry.availability === 'missing' ? 'danger' : 'warning'}>
                        {entry.availability}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-text-muted tabular-nums">
                      {formatDurationMs(entry.snapshotDurationMs)}
                    </span>
                    {playable ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() =>
                          void selectTrack(entry.trackId!, {
                            queueItemId: entry.queueItemId,
                            filePath: entry.filePathSnapshot,
                            startPlaying: true,
                          })
                        }
                        aria-label={`Play ${entry.snapshotTitle} from history`}
                        className="h-6 w-6"
                      >
                        <Play size={12} strokeWidth={2.1} aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
