import { getServices } from '../../services/index.ts';
import { useAppStore } from '../../stores/appStore.ts';
import { useMusicLibraryStore } from '../../stores/musicLibraryStore.ts';
import { useYouTubeStore } from '../../stores/youtubeStore.ts';
import { isYouTubeTrackId, type YouTubeTrackMetadata } from '../../types/index.ts';

/**
 * Shared Album/Artist navigation helper for both `local` and `youtube_music` tracks.
 * - For `local`: opens local Album/Artist detail view via `musicLibraryStore`.
 * - For `youtube_music`: checks cached `browseIds`, falls back to backend InnerTube resolver,
 *   then falls back cleanly to opening YouTube Music search tab (never dead).
 */
export async function navigateToYouTubeTrackAlbum(
  track: Pick<YouTubeTrackMetadata, 'videoId' | 'title' | 'artist' | 'album' | 'albumBrowseId'>,
): Promise<'detail' | 'search'> {
  const nav = useAppStore.getState().navigate;
  const yt = useYouTubeStore.getState();

  if (track.albumBrowseId) {
    nav('music');
    void yt.openAlbum(track.albumBrowseId);
    return 'detail';
  }

  try {
    const svc = getServices().youtube;
    const cached = await svc.getTrackBrowseIds(track.videoId);
    if (cached?.albumBrowseId) {
      nav('music');
      void yt.openAlbum(cached.albumBrowseId);
      return 'detail';
    }
    const resolved = await svc.resolveTrackBrowseIds(track.videoId, track.title, track.artist);
    if (resolved?.albumBrowseId) {
      nav('music');
      void yt.openAlbum(resolved.albumBrowseId);
      return 'detail';
    }
  } catch {
    // Fall through to YouTube Music search fallback.
  }

  const fallbackQuery = (track.album || track.title).trim();
  nav('music');
  if (fallbackQuery) {
    yt.requestYouTubeSearch(fallbackQuery);
  }
  return 'search';
}

export async function navigateToYouTubeTrackArtist(
  track: Pick<YouTubeTrackMetadata, 'videoId' | 'title' | 'artist' | 'artistBrowseId'>,
): Promise<'detail' | 'search'> {
  const nav = useAppStore.getState().navigate;
  const yt = useYouTubeStore.getState();

  if (track.artistBrowseId) {
    nav('music');
    void yt.openArtist(track.artistBrowseId);
    return 'detail';
  }

  try {
    const svc = getServices().youtube;
    const cached = await svc.getTrackBrowseIds(track.videoId);
    if (cached?.artistBrowseId) {
      nav('music');
      void yt.openArtist(cached.artistBrowseId);
      return 'detail';
    }
    const resolved = await svc.resolveTrackBrowseIds(track.videoId, track.title, track.artist);
    if (resolved?.artistBrowseId) {
      nav('music');
      void yt.openArtist(resolved.artistBrowseId);
      return 'detail';
    }
  } catch {
    // Fall through to YouTube Music search fallback.
  }

  const fallbackQuery = track.artist.trim();
  nav('music');
  if (fallbackQuery) {
    yt.requestYouTubeSearch(fallbackQuery);
  }
  return 'search';
}

export async function navigateToTrackAlbumById(
  trackId: string,
  hints?: { albumId?: string | null; title?: string; artist?: string },
): Promise<'detail' | 'search' | 'none'> {
  const nav = useAppStore.getState().navigate;
  const lib = useMusicLibraryStore.getState();

  if (isYouTubeTrackId(trackId)) {
    try {
      const ext = await getServices().youtube.getExternalTrack(trackId);
      if (ext) {
        return navigateToYouTubeTrackAlbum({
          videoId: ext.videoId,
          title: ext.title,
          artist: ext.artist,
          album: ext.album || null,
          albumBrowseId: null,
        });
      }
    } catch {
      // Fallback below.
    }
    const q = (hints?.title ?? '').trim();
    if (!q) return 'none';
    nav('music');
    useYouTubeStore.getState().requestYouTubeSearch(q);
    return 'search';
  }

  let albumId = hints?.albumId ?? null;
  if (!albumId) {
    try {
      const detail = await getServices().music.getTrackById(trackId);
      albumId = detail?.albumId ?? null;
    } catch {
      albumId = null;
    }
  }
  if (!albumId) return 'none';
  useYouTubeStore.getState().closeBrowse();
  lib.openAlbumById(albumId);
  nav('music');
  return 'detail';
}

export async function navigateToTrackArtistById(
  trackId: string,
  hints?: { artistId?: string | null; title?: string; artist?: string },
): Promise<'detail' | 'search' | 'none'> {
  const nav = useAppStore.getState().navigate;
  const lib = useMusicLibraryStore.getState();

  if (isYouTubeTrackId(trackId)) {
    try {
      const ext = await getServices().youtube.getExternalTrack(trackId);
      if (ext) {
        return navigateToYouTubeTrackArtist({
          videoId: ext.videoId,
          title: ext.title,
          artist: ext.artist,
          artistBrowseId: null,
        });
      }
    } catch {
      // Fallback below.
    }
    const q = (hints?.artist ?? '').trim();
    if (!q) return 'none';
    nav('music');
    useYouTubeStore.getState().requestYouTubeSearch(q);
    return 'search';
  }

  let artistId = hints?.artistId ?? null;
  if (!artistId) {
    try {
      const detail = await getServices().music.getTrackById(trackId);
      artistId = detail?.artistId ?? null;
    } catch {
      artistId = null;
    }
  }
  if (!artistId) return 'none';
  useYouTubeStore.getState().closeBrowse();
  lib.openArtistById(artistId);
  nav('music');
  return 'detail';
}
