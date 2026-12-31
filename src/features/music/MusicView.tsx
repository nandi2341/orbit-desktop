import { lazy, Suspense, useEffect, useState } from 'react';
import { isSqlitePersistence } from '../../services/registry.ts';
import { useMusicLibraryStore } from '../../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../../stores/playbackStore.ts';
import { useYouTubeStore } from '../../stores/youtubeStore.ts';
import { cn } from '../../utils/cn.ts';
import { MusicAlbumsView } from './components/MusicAlbumsView.tsx';
import { MusicArtistsView } from './components/MusicArtistsView.tsx';
import { MusicHomeView } from './components/MusicHomeView.tsx';
import { MusicLibraryView } from './components/MusicLibraryView.tsx';
import { MusicListeningStatsView } from './components/MusicListeningStatsView.tsx';
import { MusicPlaylistsView } from './components/MusicPlaylistsView.tsx';
import { MusicQueueView } from './components/MusicQueueView.tsx';
import { MusicSearchBar } from './components/MusicSearchBar.tsx';
import { MusicSourcesView } from './components/MusicSourcesView.tsx';
import { MusicSubNav } from './components/MusicSubNav.tsx';
import { TrackMetadataModal } from './components/TrackMetadataModal.tsx';
import { YouTubeBrowseDetailView } from './components/YouTubeBrowseDetailView.tsx';

const MusicLyricsView = lazy(() =>
  import('./components/MusicLyricsView.tsx').then((m) => ({ default: m.MusicLyricsView })),
);

/**
 * Main Music Workspace view inside ORBIT's single window shell.
 * Hydrates shared playback and library stores once and renders only the active
 * sub-view so frequent audio position ticks stay isolated inside PersistentPlayerBar.
 */
export function MusicView() {
  const activeSubView = useMusicLibraryStore((s) => s.activeSubView);
  const subSidebarCollapsed = useMusicLibraryStore((s) => s.subSidebarCollapsed);
  const toggleSubSidebar = useMusicLibraryStore((s) => s.toggleSubSidebar);
  const listeningStatsOpen = useMusicLibraryStore((s) => s.listeningStatsOpen);
  const setListeningStatsOpen = useMusicLibraryStore((s) => s.setListeningStatsOpen);
  const searchOpen = useMusicLibraryStore((s) => s.searchOpen);
  const setSearchOpen = useMusicLibraryStore((s) => s.setSearchOpen);
  const libraryInit = useMusicLibraryStore((s) => s.initialized);
  const hydrateLibrary = useMusicLibraryStore((s) => s.hydrate);
  const setSubView = useMusicLibraryStore((s) => s.setSubView);

  const playbackInit = usePlaybackStore((s) => s.initialized);
  const hydratePlayback = usePlaybackStore((s) => s.hydrate);
  const activeSourceId = usePlaybackStore((s) => s.activeSourceId);
  const sources = usePlaybackStore((s) => s.sources);
  const browseTarget = useYouTubeStore((s) => s.browseTarget);
  const closeBrowse = useYouTubeStore((s) => s.closeBrowse);
  const queueCount = usePlaybackStore(
    (s) => (s.queue?.priorityItems.length ?? 0) + (s.queue?.regularItems.length ?? 0),
  );

  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);

  useEffect(() => {
    if (!playbackInit) {
      void hydratePlayback();
    }
    if (!libraryInit) {
      void hydrateLibrary();
    }
  }, [playbackInit, libraryInit, hydratePlayback, hydrateLibrary]);

  const activeSource = sources.find((s) => s.id === activeSourceId);
  const activeSourceLabel = activeSource?.displayName ?? 'Local Library';
  const modeLabel = isSqlitePersistence() ? 'Local SQLite' : 'In-memory preview';

  // Ensure switching sub-views from any trigger dismisses YouTube detail, listening stats, and search overlays.
  useEffect(() => {
    closeBrowse();
    setListeningStatsOpen(false);
    setSearchOpen(false);
  }, [activeSubView, closeBrowse, setListeningStatsOpen, setSearchOpen]);

  // Dismiss listening stats and search if a YouTube Album/Artist browse target opens.
  useEffect(() => {
    if (browseTarget) {
      setListeningStatsOpen(false);
      setSearchOpen(false);
    }
  }, [browseTarget, setListeningStatsOpen, setSearchOpen]);

  const hasActiveOverlay = browseTarget !== null || listeningStatsOpen || searchOpen;

  return (
    <div className="flex w-full max-w-[1280px] flex-col gap-3">
      <div className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-card md:min-h-[540px] md:flex-row">
        <MusicSubNav
          activeSubView={activeSubView}
          hasActiveOverlay={hasActiveOverlay}
          activeSourceLabel={activeSourceLabel}
          queueCount={queueCount}
          collapsed={subSidebarCollapsed}
          onToggleCollapse={toggleSubSidebar}
          onSelect={(view) => {
            closeBrowse();
            setListeningStatsOpen(false);
            setSearchOpen(false);
            setSubView(view);
          }}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Workspace top search & status strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle px-5 py-3">
            <MusicSearchBar onEditMetadata={setEditingTrackId} />

            <div className="flex items-center gap-2 text-xs text-text-muted">
              <span
                aria-hidden="true"
                className={cn(
                  'h-1.5 w-1.5 rounded-pill',
                  isSqlitePersistence() ? 'bg-ready' : 'bg-info',
                )}
              />
              <span>
                {activeSourceLabel} · {modeLabel}
              </span>
            </div>
          </div>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col p-5">
            {browseTarget ? (
              <YouTubeBrowseDetailView />
            ) : listeningStatsOpen ? (
              <MusicListeningStatsView onBack={() => setListeningStatsOpen(false)} />
            ) : activeSubView === 'home' ? (
              <MusicHomeView
                onEditMetadata={setEditingTrackId}
                onOpenListeningStats={() => setListeningStatsOpen(true)}
              />
            ) : activeSubView === 'library' ? (
              <MusicLibraryView onEditMetadata={setEditingTrackId} />
            ) : activeSubView === 'albums' ? (
              <MusicAlbumsView onEditMetadata={setEditingTrackId} />
            ) : activeSubView === 'artists' ? (
              <MusicArtistsView onEditMetadata={setEditingTrackId} />
            ) : activeSubView === 'playlists' ? (
              <MusicPlaylistsView />
            ) : activeSubView === 'queue' ? (
              <MusicQueueView />
            ) : activeSubView === 'lyrics' ? (
              <Suspense
                fallback={
                  <div
                    role="status"
                    className="flex min-h-[320px] items-center justify-center text-sm text-text-muted"
                  >
                    Loading Lyrics &amp; Editor...
                  </div>
                }
              >
                <MusicLyricsView onEditMetadata={setEditingTrackId} />
              </Suspense>
            ) : (
              <MusicSourcesView />
            )}
          </div>
        </div>
      </div>

      <TrackMetadataModal
        trackId={editingTrackId}
        onClose={() => setEditingTrackId(null)}
      />
    </div>
  );
}
