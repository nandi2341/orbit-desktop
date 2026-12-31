import { useEffect } from 'react';
import { clampSeekMs, nextRepeatMode } from '../features/music/musicHelpers.ts';
import { useAppStore } from '../stores/appStore.ts';
import { useMusicLibraryStore } from '../stores/musicLibraryStore.ts';
import { usePlaybackStore } from '../stores/playbackStore.ts';
import { useYouTubeStore } from '../stores/youtubeStore.ts';

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  const ce = target.getAttribute('contenteditable');
  return ce === '' || ce === 'true';
}

function isInteractiveControl(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'button' || tag === 'a') return true;
  const role = target.getAttribute('role');
  if (role === 'button' || role === 'slider' || role === 'checkbox' || role === 'menuitem') {
    return true;
  }
  return Boolean(target.closest('button, a, [role="button"], [role="slider"]'));
}

function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('[role="dialog"], [aria-modal="true"]'));
}

/**
 * Shared toggle-back helper used by both PersistentPlayerBar buttons and
 * `L` / `Q` keyboard shortcuts so `returnRoute` behavior never diverges.
 */
export function toggleMusicOverlayView(target: 'lyrics' | 'queue'): void {
  const app = useAppStore.getState();
  const music = useMusicLibraryStore.getState();
  const yt = useYouTubeStore.getState();
  const hasYouTubeOverlay = yt.browseTarget !== null;
  const hasListeningStatsOverlay = music.listeningStatsOpen;
  const hasSearchOverlay = music.searchOpen;
  const hasAnyOverlay = hasYouTubeOverlay || hasListeningStatsOverlay || hasSearchOverlay;
  const isOnLyrics =
    app.activeRoute === 'music' && music.activeSubView === 'lyrics' && !hasAnyOverlay;
  const isOnQueue =
    app.activeRoute === 'music' && music.activeSubView === 'queue' && !hasAnyOverlay;
  const isCurrentlyOnTarget = target === 'lyrics' ? isOnLyrics : isOnQueue;

  // Always dismiss all active Music overlays so Lyrics/Queue displays in one click.
  if (hasYouTubeOverlay) {
    yt.closeBrowse();
  }
  if (hasListeningStatsOverlay) {
    music.setListeningStatsOpen(false);
  }
  if (hasSearchOverlay) {
    music.setSearchOpen(false);
  }

  if (isCurrentlyOnTarget) {
    const ret = app.returnRoute;
    const isInvalidReturn =
      !ret ||
      (ret.route === 'music' &&
        (ret.musicSubView === 'lyrics' || ret.musicSubView === 'queue'));
    if (isInvalidReturn) {
      music.setSubView('home');
      app.clearReturnRoute();
      app.navigate('music');
    } else {
      if (ret.route === 'music') {
        music.setSubView(ret.musicSubView ?? 'home');
      }
      const dest = ret.route;
      app.clearReturnRoute();
      app.navigate(dest);
    }
    return;
  }

  // Keep existing returnRoute when switching between Lyrics and Queue (even over an overlay).
  const isUnderlyingOverlay =
    app.activeRoute === 'music' &&
    (music.activeSubView === 'lyrics' || music.activeSubView === 'queue');
  if (!isUnderlyingOverlay) {
    app.setReturnRoute({
      route: app.activeRoute,
      musicSubView: app.activeRoute === 'music' ? music.activeSubView : undefined,
    });
  }
  music.setSubView(target);
  app.navigate('music');
}

/**
 * In-app music playback keyboard shortcuts (single main window only; zero OS global hotkeys).
 */
export function usePlaybackShortcuts(): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (hasOpenModalDialog()) return;
      if (isEditableElement(event.target)) return;

      const pb = usePlaybackStore.getState();
      const hasTrack = Boolean(pb.queue?.currentTrackId || pb.queue?.currentSnapshotTitle);
      const durationMs = pb.audio.durationMs ?? pb.queue?.currentSnapshotDurationMs ?? null;
      const activeSource = pb.sources.find((s) => s.id === pb.activeSourceId);
      const currentVol = activeSource ? Math.round(activeSource.volume * 100) : 50;

      // Ctrl + ArrowLeft / ArrowRight / ArrowUp / ArrowDown
      if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        if (event.key === 'ArrowLeft') {
          if (!hasTrack) return;
          event.preventDefault();
          void pb.previous();
          return;
        }
        if (event.key === 'ArrowRight') {
          if (!hasTrack && ((pb.queue?.priorityItems.length ?? 0) + (pb.queue?.regularItems.length ?? 0) === 0)) {
            return;
          }
          event.preventDefault();
          void pb.next();
          return;
        }
        if (event.key === 'ArrowUp') {
          event.preventDefault();
          const nextVol = Math.min(100, currentVol + 5);
          void pb.setSourceVolume(pb.activeSourceId, nextVol, false);
          return;
        }
        if (event.key === 'ArrowDown') {
          event.preventDefault();
          const nextVol = Math.max(0, currentVol - 5);
          void pb.setSourceVolume(pb.activeSourceId, nextVol, nextVol === 0);
          return;
        }
        return;
      }

      // Shift + ArrowLeft / ArrowRight: Seek ±5s (keeps paused state intact)
      if (event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
        if (event.key === 'ArrowLeft') {
          if (!hasTrack) return;
          event.preventDefault();
          void pb.seek(clampSeekMs(pb.audio.positionMs - 5000, durationMs));
          return;
        }
        if (event.key === 'ArrowRight') {
          if (!hasTrack) return;
          event.preventDefault();
          void pb.seek(clampSeekMs(pb.audio.positionMs + 5000, durationMs));
          return;
        }
        return;
      }

      // Ignore any other modified chords (e.g., Ctrl+K, Ctrl+S, Ctrl+R, Alt+...)
      if (event.ctrlKey || event.altKey || event.metaKey) return;

      // Space: Play / Pause (skip when focused on interactive buttons/links/sliders)
      if (event.code === 'Space' || event.key === ' ') {
        if (isInteractiveControl(event.target)) return;
        if (!hasTrack) return;
        event.preventDefault();
        if (event.repeat) return;
        void pb.togglePlayPause();
        return;
      }

      // Single-letter toggle shortcuts (ignore held-key repeats)
      if (event.repeat) return;
      const lower = event.key.toLowerCase();
      if (lower === 'm') {
        event.preventDefault();
        void pb.toggleMute();
      } else if (lower === 's') {
        event.preventDefault();
        void pb.setShuffle(!(pb.queue?.shuffleEnabled ?? false));
      } else if (lower === 'r') {
        event.preventDefault();
        void pb.setRepeat(nextRepeatMode(pb.queue?.repeatMode ?? 'off'));
      } else if (lower === 'l') {
        event.preventDefault();
        toggleMusicOverlayView('lyrics');
      } else if (lower === 'q') {
        event.preventDefault();
        toggleMusicOverlayView('queue');
      } else if (lower === 'f') {
        const trackId = pb.queue?.currentTrackId;
        if (!trackId) return;
        event.preventDefault();
        void useMusicLibraryStore.getState().toggleFavorite(trackId);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);
}
