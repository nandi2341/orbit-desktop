import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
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
import { isYouTubeTrackId, type QueueItem, type QueueLane, type RepeatMode } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  formatDurationMs,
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

interface QueueDragState {
  itemId: string;
  sourceLane: QueueLane;
  sourceIndex: number;
}

interface QueueDropTarget {
  lane: QueueLane;
  index: number;
}

function QueueLaneList({
  lane,
  items,
  currentQueueItemId,
  dragState,
  dropTarget,
  onPlayItem,
  onReorder,
  onRemove,
  onHandlePointerDown,
}: {
  lane: QueueLane;
  items: readonly QueueItem[];
  currentQueueItemId: string | null;
  dragState: QueueDragState | null;
  dropTarget: QueueDropTarget | null;
  onPlayItem: (item: QueueItem) => void;
  onReorder: (lane: QueueLane, orderedIds: string[]) => void;
  onRemove: (id: string) => void;
  onHandlePointerDown: (
    event: ReactPointerEvent<HTMLSpanElement>,
    state: QueueDragState,
  ) => void;
}) {
  return (
    <div
      data-queue-list-lane={lane}
      className="flex flex-col gap-1"
      role="list"
      aria-label={lane === 'priority' ? 'Priority queue' : 'Regular queue'}
    >
      {items.map((item, idx) => {
        const playable = item.availability === 'ready' && Boolean(item.trackId);
        const isCurrent = item.id === currentQueueItemId;
        const isDragging = dragState?.itemId === item.id;
        const showTopIndicator =
          Boolean(dragState) && dropTarget?.lane === lane && dropTarget.index === idx;
        const showBottomIndicator =
          Boolean(dragState) &&
          idx === items.length - 1 &&
          dropTarget?.lane === lane &&
          dropTarget.index === items.length;

        return (
          <div
            key={item.id}
            role="listitem"
            aria-current={isCurrent ? 'true' : undefined}
            data-queue-item-lane={lane}
            data-queue-item-index={idx}
            className={cn(
              'relative flex items-center justify-between gap-3 rounded-lg border px-3 py-2 transition-colors duration-[var(--duration-fast)]',
              isDragging
                ? 'border-accent-border bg-surface-elevated opacity-55'
                : isCurrent
                  ? 'border-accent-border bg-accent-soft'
                  : 'border-transparent hover:border-border-subtle hover:bg-surface-hover',
              showTopIndicator && 'border-t-2 border-t-accent',
              showBottomIndicator && 'border-b-2 border-b-accent',
            )}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span
                role="button"
                tabIndex={-1}
                aria-label={`Drag handle for ${item.snapshotTitle}`}
                title="Drag to reorder or move between queues"
                onPointerDown={(e) =>
                  onHandlePointerDown(e, {
                    itemId: item.id,
                    sourceLane: lane,
                    sourceIndex: idx,
                  })
                }
                className="flex h-7 w-5 shrink-0 touch-none cursor-grab items-center justify-center rounded-sm text-text-muted select-none hover:text-text-primary active:cursor-grabbing"
              >
                <GripVertical size={14} strokeWidth={1.9} aria-hidden="true" />
              </span>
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
                  {isYouTubeTrackId(item.trackId) ? (
                    <Badge tone="accent">YouTube Music</Badge>
                  ) : null}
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
  const moveQueueItem = usePlaybackStore((s) => s.moveQueueItem);
  const clearQueue = usePlaybackStore((s) => s.clearQueue);
  const setShuffle = usePlaybackStore((s) => s.setShuffle);
  const setRepeat = usePlaybackStore((s) => s.setRepeat);

  const [dragState, setDragState] = useState<QueueDragState | null>(null);
  const [dropTarget, setDropTarget] = useState<QueueDropTarget | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<QueueDragState | null>(null);
  const dropTargetRef = useRef<QueueDropTarget | null>(null);
  const moveQueueItemRef = useRef(moveQueueItem);
  moveQueueItemRef.current = moveQueueItem;

  const shuffleEnabled = queue?.shuffleEnabled ?? false;
  const repeatMode = queue?.repeatMode ?? 'off';
  const priorityItems = queue?.priorityItems ?? [];
  const regularItems = queue?.regularItems ?? [];
  const hasCurrent = Boolean(queue?.currentTrackId || queue?.currentSnapshotTitle);
  const totalQueued = priorityItems.length + regularItems.length;
  const RepeatIcon = repeatMode === 'one' ? Repeat1 : Repeat;

  useEffect(() => {
    function hitTestDropTarget(clientX: number, clientY: number): QueueDropTarget | null {
      const root = containerRef.current;
      if (!root) return null;

      // 1. Check empty lane drop zones first.
      const emptyZones = root.querySelectorAll<HTMLElement>('[data-queue-empty-lane]');
      for (const zone of emptyZones) {
        const rect = zone.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const lane = zone.dataset.queueEmptyLane as QueueLane;
          return { lane, index: 0 };
        }
      }

      // 2. Check rows across Priority and Regular lanes.
      const rows = root.querySelectorAll<HTMLElement>('[data-queue-item-lane]');
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const lane = row.dataset.queueItemLane as QueueLane;
          const idx = Number(row.dataset.queueItemIndex);
          const isAfter = clientY > rect.top + rect.height / 2;
          return { lane, index: isAfter ? idx + 1 : idx };
        }
      }

      // 3. Snap to start/end when hovering just above or below a non-empty lane list.
      const lists = root.querySelectorAll<HTMLElement>('[data-queue-list-lane]');
      for (const list of lists) {
        const rect = list.getBoundingClientRect();
        if (clientX < rect.left || clientX > rect.right) continue;
        const count = list.querySelectorAll('[data-queue-item-lane]').length;
        const lane = list.dataset.queueListLane as QueueLane;
        if (clientY >= rect.top - 12 && clientY < rect.top) {
          return { lane, index: 0 };
        }
        if (clientY > rect.bottom && clientY <= rect.bottom + 12) {
          return { lane, index: count };
        }
        if (clientY >= rect.top && clientY <= rect.bottom) {
          return dropTargetRef.current;
        }
      }

      return null;
    }

    function clearDragVisuals() {
      dragStateRef.current = null;
      dropTargetRef.current = null;
      setDragState(null);
      setDropTarget(null);
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
      }
    }

    function handlePointerMove(event: PointerEvent) {
      if (!dragStateRef.current) return;
      const next = hitTestDropTarget(event.clientX, event.clientY);
      const prev = dropTargetRef.current;
      if (
        prev?.lane !== next?.lane ||
        prev?.index !== next?.index
      ) {
        dropTargetRef.current = next;
        setDropTarget(next);
      }
    }

    function handlePointerUp() {
      const active = dragStateRef.current;
      const target = dropTargetRef.current;
      if (!active) return;
      clearDragVisuals();
      if (!target) return;

      const adjustedIndex =
        active.sourceLane === target.lane && target.index > active.sourceIndex
          ? target.index - 1
          : target.index;

      if (active.sourceLane === target.lane && adjustedIndex === active.sourceIndex) {
        return;
      }

      void moveQueueItemRef.current(active.itemId, target.lane, adjustedIndex);
    }

    function handlePointerCancel() {
      if (!dragStateRef.current) return;
      clearDragVisuals();
    }

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      clearDragVisuals();
    };
  }, []);

  function handleHandlePointerDown(
    event: ReactPointerEvent<HTMLSpanElement>,
    state: QueueDragState,
  ) {
    if (event.button !== 0) return;
    event.preventDefault();
    dragStateRef.current = state;
    dropTargetRef.current = { lane: state.sourceLane, index: state.sourceIndex };
    setDragState(state);
    setDropTarget({ lane: state.sourceLane, index: state.sourceIndex });
    if (typeof document !== 'undefined') {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
    }
  }

  function handlePlayQueueItem(item: QueueItem) {
    if (!item.trackId) return;
    void selectTrack(item.trackId, {
      queueItemId: item.id,
      filePath: item.filePathSnapshot,
      startPlaying: true,
    });
  }

  return (
    <div ref={containerRef} className={cn('flex flex-col gap-5', dragState && 'select-none')}>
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

      {/* Current Track */}
      <section aria-labelledby="queue-current-track-heading" className="flex flex-col gap-2">
        <h3 id="queue-current-track-heading" className="m-0 text-sm font-semibold text-text-primary">
          Current Track
        </h3>
        {hasCurrent ? (
          <div
            aria-current="true"
            className="flex items-center gap-3 rounded-lg border border-accent-border bg-accent-soft p-3"
          >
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
                {queue?.currentSnapshotArtist || 'Unknown artist'}
                {deviceDisconnected
                  ? ' · Device disconnected'
                  : audioState === 'paused'
                    ? ' · Paused'
                    : ''}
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
          <div
            data-queue-empty-lane="priority"
            className={cn(
              'rounded-lg border px-4 py-4 text-xs text-text-secondary transition-colors duration-[var(--duration-fast)]',
              dragState && dropTarget?.lane === 'priority'
                ? 'border-dashed border-accent-border bg-accent-soft text-accent'
                : dragState
                  ? 'border-dashed border-border-strong bg-bg/60'
                  : 'border-border-subtle bg-bg/40',
            )}
          >
            {dragState ? 'Drop here to move into Priority Queue (Play Next).' : 'No Play Next items queued.'}
          </div>
        ) : (
          <QueueLaneList
            lane="priority"
            items={priorityItems}
            currentQueueItemId={queue?.currentQueueItemId ?? null}
            dragState={dragState}
            dropTarget={dropTarget}
            onPlayItem={handlePlayQueueItem}
            onReorder={(lane, ids) => void reorderQueue(lane, ids)}
            onRemove={(id) => void removeQueueItem(id)}
            onHandlePointerDown={handleHandlePointerDown}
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
          <div
            data-queue-empty-lane="regular"
            className={cn(
              'flex items-center gap-2 rounded-lg border px-4 py-5 text-xs text-text-secondary transition-colors duration-[var(--duration-fast)]',
              dragState && dropTarget?.lane === 'regular'
                ? 'border-dashed border-accent-border bg-accent-soft text-accent'
                : dragState
                  ? 'border-dashed border-border-strong bg-bg/60'
                  : 'border-border-subtle bg-bg/40',
            )}
          >
            <ListVideo size={15} strokeWidth={1.8} className="text-text-muted" aria-hidden="true" />
            <span>
              {dragState
                ? 'Drop here to move into Regular Queue.'
                : 'Regular Queue is empty. Add tracks from your library to build a session.'}
            </span>
          </div>
        ) : (
          <QueueLaneList
            lane="regular"
            items={regularItems}
            currentQueueItemId={queue?.currentQueueItemId ?? null}
            dragState={dragState}
            dropTarget={dropTarget}
            onPlayItem={handlePlayQueueItem}
            onReorder={(lane, ids) => void reorderQueue(lane, ids)}
            onRemove={(id) => void removeQueueItem(id)}
            onHandlePointerDown={handleHandlePointerDown}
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
                    {isYouTubeTrackId(entry.trackId) ? (
                      <Badge tone="accent">YouTube Music</Badge>
                    ) : null}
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
