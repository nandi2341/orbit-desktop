import { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ListMusic,
  ListPlus,
  Loader2,
  Play,
  X,
} from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { useYouTubeStore } from '../../../stores/youtubeStore.ts';
import type { YouTubeTrackMetadata } from '../../../types/index.ts';
import { formatDurationMs, pluralize } from '../musicHelpers.ts';
import { MusicArtwork } from './MusicArtwork.tsx';

/**
 * Isolated YouTube Music Album & Artist detail views powered by InnerTube `browse`.
 * Uses semantic design tokens only (no backdrop blur, no hardcoded hex colors).
 * Never inserts browsed catalog items into local `Your Library`.
 */
export function YouTubeBrowseDetailView() {
  const target = useYouTubeStore((s) => s.browseTarget);
  const albumDetail = useYouTubeStore((s) => s.albumDetail);
  const artistDetail = useYouTubeStore((s) => s.artistDetail);
  const loading = useYouTubeStore((s) => s.browseLoading);
  const error = useYouTubeStore((s) => s.browseError);
  const loadingVideoId = useYouTubeStore((s) => s.loadingTrackVideoId);
  const browseHistory = useYouTubeStore((s) => s.browseHistory);

  const openAlbum = useYouTubeStore((s) => s.openAlbum);
  const openArtist = useYouTubeStore((s) => s.openArtist);
  const goBackBrowse = useYouTubeStore((s) => s.goBackBrowse);
  const closeBrowse = useYouTubeStore((s) => s.closeBrowse);
  const playTrack = useYouTubeStore((s) => s.playTrack);
  const enqueueTrack = useYouTubeStore((s) => s.enqueueTrack);

  const [queueBusy, setQueueBusy] = useState(false);

  if (!target) return null;

  async function handlePlayAll(tracks: YouTubeTrackMetadata[]) {
    if (tracks.length === 0) return;
    setQueueBusy(true);
    try {
      await playTrack(tracks[0]);
      for (const t of tracks.slice(1)) {
        await enqueueTrack(t, 'regular');
      }
    } finally {
      setQueueBusy(false);
    }
  }

  async function handleEnqueueAll(tracks: YouTubeTrackMetadata[]) {
    if (tracks.length === 0) return;
    setQueueBusy(true);
    try {
      for (const t of tracks) {
        await enqueueTrack(t, 'regular');
      }
    } finally {
      setQueueBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={goBackBrowse}>
          <ArrowLeft size={14} strokeWidth={2} aria-hidden="true" />
          <span>{browseHistory.length > 0 ? 'Back' : 'Back to library'}</span>
        </Button>
        <div className="flex items-center gap-2">
          <Badge tone="accent">YouTube Music</Badge>
          <Button variant="ghost" size="sm" iconOnly onClick={closeBrowse} aria-label="Close YouTube detail view">
            <X size={14} strokeWidth={2} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {loading ? (
        <div role="status" className="flex min-h-[280px] flex-col items-center justify-center gap-2 text-xs text-text-muted">
          <Loader2 size={20} strokeWidth={2} className="animate-spin text-accent" aria-hidden="true" />
          <span>Loading {target.kind === 'album' ? 'album' : 'artist'} from YouTube Music...</span>
        </div>
      ) : error ? (
        <div role="alert" className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-xs text-danger">
          <AlertCircle size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : target.kind === 'album' && albumDetail ? (
        <>
          <div className="flex flex-wrap items-end gap-5 rounded-lg border border-border-subtle bg-bg/40 p-5">
            <MusicArtwork
              src={albumDetail.thumbnailUrl}
              alt={`${albumDetail.title} cover`}
              size="lg"
              variant="album"
              className="h-32 w-32"
            />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="text-[11px] font-medium text-text-muted">
                Album{albumDetail.year ? ` · ${albumDetail.year}` : ''} · {albumDetail.tracks.length}{' '}
                {pluralize(albumDetail.tracks.length, 'track')}
              </div>
              <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
                {albumDetail.title}
              </h2>
              {albumDetail.artistBrowseId ? (
                <button
                  type="button"
                  onClick={() => void openArtist(albumDetail.artistBrowseId!)}
                  className="w-fit cursor-pointer border-0 bg-transparent p-0 text-left text-xs font-medium text-accent hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring"
                >
                  {albumDetail.artist}
                </button>
              ) : (
                <div className="text-xs text-text-secondary">{albumDetail.artist}</div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  variant="primary"
                  size="sm"
                  disabled={queueBusy || albumDetail.tracks.length === 0}
                  onClick={() => void handlePlayAll(albumDetail.tracks)}
                >
                  <Play size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>Play all</span>
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={queueBusy || albumDetail.tracks.length === 0}
                  onClick={() => void handleEnqueueAll(albumDetail.tracks)}
                >
                  <ListMusic size={13} strokeWidth={2} aria-hidden="true" />
                  <span>Add all to queue</span>
                </Button>
              </div>
            </div>
          </div>

          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label="Album tracks">
            {albumDetail.tracks.map((track, idx) => {
              const isLoading = loadingVideoId === track.videoId;
              return (
                <li
                  key={`${track.videoId}-${idx}`}
                  className="flex items-center gap-2 rounded-md border border-transparent px-3 py-2 hover:border-border-subtle hover:bg-surface-hover"
                >
                  <button
                    type="button"
                    disabled={isLoading}
                    onClick={() => void playTrack(track)}
                    className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-left text-xs disabled:opacity-70"
                  >
                    <span className="w-5 shrink-0 text-right text-[11px] text-text-muted tabular-nums">
                      {isLoading ? (
                        <Loader2 size={12} strokeWidth={2} className="inline animate-spin text-accent" aria-hidden="true" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-text-primary">{track.title}</div>
                      <div className="truncate text-[11px] text-text-muted">{track.artist}</div>
                    </div>
                    <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                      {formatDurationMs(track.durationMs)}
                    </span>
                  </button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => void enqueueTrack(track, 'priority')}
                    aria-label={`Play ${track.title} next`}
                    title="Play next"
                    className="h-7 w-7"
                  >
                    <ListPlus size={13} strokeWidth={1.9} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    iconOnly
                    onClick={() => void enqueueTrack(track, 'regular')}
                    aria-label={`Add ${track.title} to queue`}
                    title="Add to queue"
                    className="h-7 w-7"
                  >
                    <ListMusic size={13} strokeWidth={1.9} aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      ) : target.kind === 'artist' && artistDetail ? (
        <>
          <div className="flex flex-wrap items-center gap-5 rounded-lg border border-border-subtle bg-bg/40 p-5">
            <MusicArtwork
              src={artistDetail.thumbnailUrl}
              alt={`${artistDetail.name} photo`}
              size="lg"
              className="h-24 w-24 rounded-pill"
            />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-text-muted">Artist</div>
              <h2 className="m-0 text-xl font-bold tracking-[-0.02em] text-text-primary">
                {artistDetail.name}
              </h2>
              {artistDetail.topSongs.length > 0 ? (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={queueBusy}
                    onClick={() => void handlePlayAll(artistDetail.topSongs)}
                  >
                    <Play size={13} strokeWidth={2.2} aria-hidden="true" />
                    <span>Play top songs</span>
                  </Button>
                </div>
              ) : null}
            </div>
          </div>

          {artistDetail.topSongs.length > 0 ? (
            <section className="flex flex-col gap-2">
              <h3 className="m-0 text-sm font-semibold text-text-primary">Top songs</h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {artistDetail.topSongs.map((track) => {
                  const isLoading = loadingVideoId === track.videoId;
                  return (
                    <li
                      key={track.videoId}
                      className="flex items-center gap-2 rounded-md border border-transparent px-2.5 py-1.5 hover:border-border-subtle hover:bg-surface-hover"
                    >
                      <button
                        type="button"
                        disabled={isLoading}
                        onClick={() => void playTrack(track)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 border-0 bg-transparent p-0 text-left text-xs"
                      >
                        <MusicArtwork src={track.thumbnailUrl} alt={`${track.title} cover`} size="xs" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium text-text-primary">{track.title}</div>
                          <div className="truncate text-[11px] text-text-muted">
                            {track.album || track.artist}
                          </div>
                        </div>
                        <span className="shrink-0 text-[11px] text-text-muted tabular-nums">
                          {isLoading ? (
                            <Loader2 size={12} strokeWidth={2} className="inline animate-spin text-accent" aria-hidden="true" />
                          ) : (
                            formatDurationMs(track.durationMs)
                          )}
                        </span>
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        iconOnly
                        onClick={() => void enqueueTrack(track, 'regular')}
                        aria-label={`Add ${track.title} to queue`}
                        title="Add to queue"
                        className="h-7 w-7"
                      >
                        <ListMusic size={13} strokeWidth={1.9} aria-hidden="true" />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}

          {artistDetail.albums.length > 0 ? (
            <section className="flex flex-col gap-2.5">
              <h3 className="m-0 text-sm font-semibold text-text-primary">Albums</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {artistDetail.albums.map((alb) => (
                  <button
                    key={alb.browseId}
                    type="button"
                    onClick={() => void openAlbum(alb.browseId)}
                    className="flex cursor-pointer flex-col gap-2 rounded-lg border border-border-subtle bg-bg/40 p-2.5 text-left transition-colors hover:border-accent-border hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <MusicArtwork src={alb.thumbnailUrl} alt={`${alb.title} cover`} size="card" variant="album" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-text-primary">{alb.title}</div>
                      {alb.subtitle ? (
                        <div className="truncate text-[11px] text-text-muted">{alb.subtitle}</div>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {artistDetail.singles.length > 0 ? (
            <section className="flex flex-col gap-2.5">
              <h3 className="m-0 text-sm font-semibold text-text-primary">Singles &amp; EPs</h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {artistDetail.singles.map((s) => (
                  <button
                    key={s.browseId}
                    type="button"
                    onClick={() => void openAlbum(s.browseId)}
                    className="flex cursor-pointer flex-col gap-2 rounded-lg border border-border-subtle bg-bg/40 p-2.5 text-left transition-colors hover:border-accent-border hover:bg-surface-hover focus-visible:outline-2 focus-visible:outline-focus-ring"
                  >
                    <MusicArtwork src={s.thumbnailUrl} alt={`${s.title} cover`} size="card" variant="album" />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-text-primary">{s.title}</div>
                      {s.subtitle ? (
                        <div className="truncate text-[11px] text-text-muted">{s.subtitle}</div>
                      ) : null}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
