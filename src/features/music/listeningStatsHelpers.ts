import type {
  ListeningStatsRange,
  ListeningStatsReport,
  ListeningStatsSourceFilter,
} from '../../types/index.ts';
import { buildArtworkUrl } from './musicHelpers.ts';

export type ShareCardFormat = 'story' | 'square';

export const HEATMAP_DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export const HEATMAP_SLOT_LABELS = ['Night', 'Early', 'Morn', 'Midday', 'Eve', 'Late'] as const;
export const HEATMAP_SLOT_RANGES = [
  '00-04',
  '04-08',
  '08-12',
  '12-16',
  '16-20',
  '20-24',
] as const;

export const SHARE_CARD_DIMENSIONS: Record<ShareCardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
};

export interface DeltaPercentResult {
  percent: number;
  label: string;
  direction: 'up' | 'down' | 'flat';
}

export interface ShareThemePalette {
  bg: string;
  surface: string;
  surfaceElevated: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  border: string;
  borderSubtle: string;
  fontSans: string;
}

export function formatListenedShort(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return '0m';
  }
  const totalMinutes = Math.floor(ms / 60_000);
  if (totalMinutes < 1) {
    return '<1m';
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours <= 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatListenedMinutes(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return '0 min';
  }
  const minutes = Math.round(ms / 60_000);
  return `${minutes} min`;
}

export function formatSessionDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) {
    return '0m';
  }
  if (ms < 60_000) {
    return `${Math.max(1, Math.round(ms / 1000))}s`;
  }
  return formatListenedShort(ms);
}

export function formatDeltaPercent(
  currentMs: number,
  previousMs: number | null | undefined,
): DeltaPercentResult | null {
  if (previousMs === null || previousMs === undefined || !Number.isFinite(previousMs)) {
    return null;
  }
  if (previousMs <= 0) {
    if (currentMs <= 0) {
      return { percent: 0, label: '0% vs previous period', direction: 'flat' };
    }
    return { percent: 100, label: 'New activity vs previous period', direction: 'up' };
  }
  const raw = Math.round(((currentMs - previousMs) / previousMs) * 100);
  if (raw === 0) {
    return { percent: 0, label: '0% vs previous period', direction: 'flat' };
  }
  const sign = raw > 0 ? '+' : '';
  return {
    percent: raw,
    label: `${sign}${raw}% vs previous period`,
    direction: raw > 0 ? 'up' : 'down',
  };
}

export function getRangeLabel(range: ListeningStatsRange): string {
  switch (range) {
    case 'week':
      return 'Week';
    case 'month':
      return 'Month';
    case 'all_time':
      return 'All time';
  }
}

export function getSourceFilterLabel(source: ListeningStatsSourceFilter): string {
  switch (source) {
    case 'all':
      return 'All sources';
    case 'local':
      return 'Local';
    case 'youtube_music':
      return 'YouTube Music';
  }
}

export function getHeatmapIntensity(listenedMs: number, maxMs: number): 0 | 1 | 2 | 3 | 4 {
  if (listenedMs <= 0 || maxMs <= 0) return 0;
  const ratio = listenedMs / maxMs;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export function buildShareFilename(
  range: ListeningStatsRange,
  source: ListeningStatsSourceFilter,
): string {
  const safeRange = range.replace(/_/g, '-');
  const safeSource = source.replace(/_/g, '-');
  return `orbit-listening-stats-${safeRange}-${safeSource}.png`;
}

export function getInitials(label: string): string {
  const parts = label
    .trim()
    .split(/\s+/)
    .filter((p) => p.length > 0);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function readShareThemePalette(): ShareThemePalette {
  const fallbackFont = 'Inter, system-ui, -apple-system, Segoe UI, sans-serif';
  if (typeof document === 'undefined' || typeof getComputedStyle === 'undefined') {
    return {
      bg: 'Canvas',
      surface: 'Canvas',
      surfaceElevated: 'ButtonFace',
      accent: 'Highlight',
      accentSoft: 'ButtonFace',
      accentBorder: 'GrayText',
      textPrimary: 'CanvasText',
      textSecondary: 'CanvasText',
      textMuted: 'GrayText',
      border: 'GrayText',
      borderSubtle: 'GrayText',
      fontSans: fallbackFont,
    };
  }
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    bg: read('--color-bg', 'Canvas'),
    surface: read('--color-surface', 'Canvas'),
    surfaceElevated: read('--color-surface-elevated', 'ButtonFace'),
    accent: read('--color-accent', 'Highlight'),
    accentSoft: read('--color-accent-soft', 'ButtonFace'),
    accentBorder: read('--color-accent-border', 'GrayText'),
    textPrimary: read('--color-text-primary', 'CanvasText'),
    textSecondary: read('--color-text-secondary', 'CanvasText'),
    textMuted: read('--color-text-muted', 'GrayText'),
    border: read('--color-border', 'GrayText'),
    borderSubtle: read('--color-border-subtle', 'GrayText'),
    fontSans: read('--font-sans', fallbackFont),
  };
}

/**
 * Loads only local ORBIT artwork protocol images (`orbit-artwork`) so the share
 * `<canvas>` stays strictly offline and immune to cross-origin tainting.
 */
export async function loadLocalArtworkImages(
  cacheKeys: readonly (string | null | undefined)[],
): Promise<Map<string, HTMLImageElement>> {
  const uniqueKeys = Array.from(
    new Set(cacheKeys.filter((k): k is string => typeof k === 'string' && k.length > 0)),
  );
  const loaded = new Map<string, HTMLImageElement>();
  if (typeof Image === 'undefined' || uniqueKeys.length === 0) {
    return loaded;
  }

  await Promise.all(
    uniqueKeys.map(
      (key) =>
        new Promise<void>((resolve) => {
          const url = buildArtworkUrl(key);
          if (!url) {
            resolve();
            return;
          }
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => {
            loaded.set(key, img);
            resolve();
          };
          img.onerror = () => resolve();
          img.src = url;
        }),
    ),
  );
  return loaded;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 1 && ctx.measureText(`${clipped}...`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}...`;
}

function drawCoverTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  radius: number,
  image: HTMLImageElement | undefined,
  fallbackText: string,
  palette: ShareThemePalette,
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.clip();
  if (image && image.naturalWidth > 0 && image.naturalHeight > 0) {
    const scale = Math.max(size / image.naturalWidth, size / image.naturalHeight);
    const drawW = image.naturalWidth * scale;
    const drawH = image.naturalHeight * scale;
    const dx = x + (size - drawW) / 2;
    const dy = y + (size - drawH) / 2;
    ctx.drawImage(image, dx, dy, drawW, drawH);
  } else {
    ctx.fillStyle = palette.surfaceElevated;
    ctx.fillRect(x, y, size, size);
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `600 ${Math.round(size * 0.34)}px ${palette.fontSans}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(getInitials(fallbackText), x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();

  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, radius);
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawOrbitalCoreMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  bodyColor: string,
  dotColor: string,
): void {
  const s = size / 64;
  const cx = x + size / 2;
  const cy = y + size / 2;
  const angle = (-42 * Math.PI) / 180;

  const paintOnContext = (target: CanvasRenderingContext2D, ox: number, oy: number, scale: number) => {
    const unit = s * scale;
    const tcx = ox + (size * scale) / 2;
    const tcy = oy + (size * scale) / 2;

    // Back half of the tilted orbital ring
    target.save();
    target.translate(tcx, tcy);
    target.rotate(angle);
    target.beginPath();
    target.ellipse(0, 0, 22.5 * unit, 7.25 * unit, 0, Math.PI, Math.PI * 2);
    target.strokeStyle = bodyColor;
    target.lineWidth = 2.8 * unit;
    target.lineCap = 'round';
    target.stroke();
    target.restore();

    // Cut out the core footprint so the back ring stops cleanly behind the core
    target.save();
    target.globalCompositeOperation = 'destination-out';
    target.beginPath();
    target.arc(tcx, tcy, 14 * unit, 0, Math.PI * 2);
    target.fill();
    target.restore();

    // Core sphere
    target.save();
    target.beginPath();
    target.arc(tcx, tcy, 11.5 * unit, 0, Math.PI * 2);
    target.fillStyle = bodyColor;
    target.fill();

    // Cut out the front ring passage across the core
    target.globalCompositeOperation = 'destination-out';
    target.translate(tcx, tcy);
    target.rotate(angle);
    target.beginPath();
    target.ellipse(0, 0, 22.5 * unit, 7.25 * unit, 0, 0, Math.PI);
    target.strokeStyle = bodyColor;
    target.lineWidth = 6.2 * unit;
    target.lineCap = 'round';
    target.stroke();
    target.restore();

    // Front orbital arc and satellite dot
    target.save();
    target.translate(tcx, tcy);
    target.rotate(angle);
    target.beginPath();
    target.ellipse(0, 0, 22.5 * unit, 7.25 * unit, 0, 0, Math.PI);
    target.strokeStyle = bodyColor;
    target.lineWidth = 2.8 * unit;
    target.lineCap = 'round';
    target.stroke();

    target.beginPath();
    target.arc((50.4 - 32) * unit, (27.8 - 32) * unit, 3.4 * unit, 0, Math.PI * 2);
    target.fillStyle = dotColor;
    target.fill();
    target.restore();
  };

  if (typeof document !== 'undefined') {
    const scale = 2;
    const offscreen = document.createElement('canvas');
    offscreen.width = Math.ceil(size * scale);
    offscreen.height = Math.ceil(size * scale);
    const offCtx = offscreen.getContext('2d');
    if (offCtx) {
      paintOnContext(offCtx, 0, 0, scale);
      ctx.drawImage(offscreen, x, y, size, size);
      return;
    }
  }

  // Fallback when running outside a DOM canvas environment
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(0, 0, 22.5 * s, 7.25 * s, 0, Math.PI, Math.PI * 2);
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = 2.8 * s;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 11.5 * s, 0, Math.PI * 2);
  ctx.fillStyle = bodyColor;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.ellipse(0, 0, 22.5 * s, 7.25 * s, 0, 0, Math.PI);
  ctx.strokeStyle = bodyColor;
  ctx.lineWidth = 2.8 * s;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc((50.4 - 32) * s, (27.8 - 32) * s, 3.4 * s, 0, Math.PI * 2);
  ctx.fillStyle = dotColor;
  ctx.fill();
  ctx.restore();
}

/**
 * Pure HTML5 Canvas 2D renderer producing an offline PNG share card
 * matching ORBIT's active Light/Dark semantic theme tokens.
 */
export function renderListeningStatsShareCard(
  canvas: HTMLCanvasElement,
  report: ListeningStatsReport,
  format: ShareCardFormat,
  palette: ShareThemePalette,
  images: ReadonlyMap<string, HTMLImageElement>,
): void {
  const dims = SHARE_CARD_DIMENSIONS[format];
  canvas.width = dims.width;
  canvas.height = dims.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const isStory = format === 'story';
  const pad = isStory ? 76 : 64;
  const contentW = dims.width - pad * 2;
  const { summary } = report;

  // Base matte background
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, dims.width, dims.height);

  // Subtle accent wash behind upper header for depth without neon glow
  const wash = ctx.createLinearGradient(0, 0, dims.width, isStory ? 620 : 380);
  wash.addColorStop(0, palette.accentSoft);
  wash.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, dims.width, isStory ? 700 : 420);

  // Outer card frame
  const cardPad = isStory ? 38 : 30;
  drawRoundedRect(
    ctx,
    cardPad,
    cardPad,
    dims.width - cardPad * 2,
    dims.height - cardPad * 2,
    36,
  );
  ctx.strokeStyle = palette.borderSubtle;
  ctx.lineWidth = 2;
  ctx.stroke();

  let cursorY = isStory ? 112 : 84;

  // Top brand row (inline Orbital Core vector mark, 100% offline & untainted)
  const headerMarkSize = isStory ? 38 : 30;
  const headerLineH = isStory ? 30 : 24;
  drawOrbitalCoreMark(
    ctx,
    pad,
    cursorY - (headerMarkSize - headerLineH) / 2,
    headerMarkSize,
    palette.textPrimary,
    palette.accent,
  );
  const brandTextX = pad + headerMarkSize + (isStory ? 12 : 10);

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.accent;
  ctx.font = `700 ${headerLineH}px ${palette.fontSans}`;
  ctx.fillText('ORBIT', brandTextX, cursorY);
  const orbitWidth = ctx.measureText('ORBIT').width;

  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 ${headerLineH}px ${palette.fontSans}`;
  ctx.fillText(' · Listening Stats', brandTextX + orbitWidth, cursorY);

  const periodTag = `${getRangeLabel(summary.range)} · ${getSourceFilterLabel(summary.sourceFilter)}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 ${isStory ? 24 : 20}px ${palette.fontSans}`;
  ctx.fillText(periodTag, dims.width - pad, cursorY + 4);

  cursorY += isStory ? 96 : 64;

  // Hero listening time
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.textMuted;
  ctx.font = `600 ${isStory ? 22 : 18}px ${palette.fontSans}`;
  ctx.fillText('TOTAL LISTENING TIME', pad, cursorY);
  cursorY += isStory ? 38 : 30;

  ctx.fillStyle = palette.textPrimary;
  ctx.font = `700 ${isStory ? 116 : 82}px ${palette.fontSans}`;
  ctx.fillText(formatListenedShort(summary.totalListenedMs), pad, cursorY);
  cursorY += isStory ? 128 : 92;

  const delta = formatDeltaPercent(summary.totalListenedMs, summary.previousPeriodListenedMs);
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `500 ${isStory ? 26 : 20}px ${palette.fontSans}`;
  const minuteLine = delta
    ? `${formatListenedMinutes(summary.totalListenedMs)} · ${delta.label}`
    : `${formatListenedMinutes(summary.totalListenedMs)} total`;
  ctx.fillText(truncateText(ctx, minuteLine, contentW), pad, cursorY);
  cursorY += isStory ? 72 : 48;

  // Compact stats row: Plays, Streak, Explored
  const statsBoxH = isStory ? 132 : 96;
  const colGap = 20;
  const colW = (contentW - colGap * 2) / 3;
  const statItems = [
    { label: 'PLAYS', value: String(summary.totalPlays) },
    { label: 'STREAK', value: `${summary.currentStreakDays}d` },
    { label: 'EXPLORED', value: `${summary.exploredTracks}` },
  ];

  statItems.forEach((item, idx) => {
    const x = pad + idx * (colW + colGap);
    drawRoundedRect(ctx, x, cursorY, colW, statsBoxH, 22);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.borderSubtle;
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 ${isStory ? 18 : 15}px ${palette.fontSans}`;
    ctx.fillText(item.label, x + 24, cursorY + (isStory ? 26 : 18));

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${isStory ? 44 : 34}px ${palette.fontSans}`;
    ctx.fillText(item.value, x + 24, cursorY + (isStory ? 60 : 44));
  });

  cursorY += statsBoxH + (isStory ? 44 : 30);

  // Top Artist block
  const topArtist = report.topArtists[0] ?? null;
  if (topArtist) {
    const artistBoxH = isStory ? 168 : 122;
    drawRoundedRect(ctx, pad, cursorY, contentW, artistBoxH, 26);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.strokeStyle = palette.accentBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const artSize = isStory ? 112 : 84;
    const artX = pad + 26;
    const artY = cursorY + (artistBoxH - artSize) / 2;
    const artistImg = topArtist.artworkCacheKey ? images.get(topArtist.artworkCacheKey) : undefined;
    drawCoverTile(ctx, artX, artY, artSize, 18, artistImg, topArtist.artist, palette);

    const textX = artX + artSize + 28;
    const textMaxW = contentW - artSize - 80;
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.accent;
    ctx.font = `600 ${isStory ? 19 : 16}px ${palette.fontSans}`;
    ctx.fillText('TOP ARTIST', textX, cursorY + (isStory ? 34 : 22));

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `700 ${isStory ? 42 : 30}px ${palette.fontSans}`;
    ctx.fillText(truncateText(ctx, topArtist.artist, textMaxW), textX, cursorY + (isStory ? 64 : 46));

    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isStory ? 22 : 18}px ${palette.fontSans}`;
    const playWord = topArtist.plays === 1 ? 'play' : 'plays';
    ctx.fillText(
      `${topArtist.plays} ${playWord} · ${formatListenedShort(topArtist.listenedMs)}`,
      textX,
      cursorY + (isStory ? 118 : 84),
    );

    cursorY += artistBoxH + (isStory ? 54 : 34);
  }

  // Top 5 Songs
  const topFive = report.topSongs.slice(0, 5);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.textMuted;
  ctx.font = `600 ${isStory ? 21 : 17}px ${palette.fontSans}`;
  ctx.fillText('TOP SONGS', pad, cursorY);
  cursorY += isStory ? 44 : 30;

  const rowH = isStory ? 124 : 74;
  const coverSize = isStory ? 84 : 52;
  const rowGap = isStory ? 18 : 10;

  if (topFive.length === 0) {
    ctx.fillStyle = palette.textSecondary;
    ctx.font = `500 ${isStory ? 26 : 20}px ${palette.fontSans}`;
    ctx.fillText('No completed listening events in this range yet.', pad, cursorY + 12);
  } else {
    topFive.forEach((song, idx) => {
      const y = cursorY + idx * (rowH + rowGap);
      drawRoundedRect(ctx, pad, y, contentW, rowH, 18);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.strokeStyle = palette.borderSubtle;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Rank
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = idx === 0 ? palette.accent : palette.textMuted;
      ctx.font = `700 ${isStory ? 30 : 22}px ${palette.fontSans}`;
      ctx.fillText(String(idx + 1), pad + (isStory ? 38 : 28), y + rowH / 2);

      // Cover
      const imgX = pad + (isStory ? 74 : 56);
      const imgY = y + (rowH - coverSize) / 2;
      const songImg = song.artworkCacheKey ? images.get(song.artworkCacheKey) : undefined;
      drawCoverTile(ctx, imgX, imgY, coverSize, 12, songImg, song.title, palette);

      // Title & Artist
      const tx = imgX + coverSize + (isStory ? 24 : 18);
      const rightReserve = isStory ? 150 : 120;
      const maxTextW = pad + contentW - tx - rightReserve;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = palette.textPrimary;
      ctx.font = `600 ${isStory ? 28 : 20}px ${palette.fontSans}`;
      ctx.fillText(truncateText(ctx, song.title, maxTextW), tx, y + rowH * (isStory ? 0.44 : 0.45));

      ctx.fillStyle = palette.textSecondary;
      ctx.font = `400 ${isStory ? 22 : 16}px ${palette.fontSans}`;
      ctx.fillText(
        truncateText(ctx, song.artist || 'Unknown artist', maxTextW),
        tx,
        y + rowH * (isStory ? 0.74 : 0.76),
      );

      // Play count
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `600 ${isStory ? 23 : 17}px ${palette.fontSans}`;
      const pLabel = song.plays === 1 ? '1 play' : `${song.plays} plays`;
      ctx.fillText(pLabel, pad + contentW - 26, y + rowH / 2);
    });
  }

  // Footer watermark with Orbital Core mark
  const footerMarkSize = isStory ? 24 : 20;
  const footerBottomY = dims.height - (isStory ? 72 : 48);
  drawOrbitalCoreMark(
    ctx,
    pad,
    footerBottomY - footerMarkSize + 2,
    footerMarkSize,
    palette.textMuted,
    palette.accent,
  );
  ctx.textBaseline = 'bottom';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.textMuted;
  ctx.font = `500 ${isStory ? 20 : 16}px ${palette.fontSans}`;
  ctx.fillText(
    'Local-first · Generated offline by ORBIT',
    pad + footerMarkSize + 10,
    footerBottomY,
  );

  ctx.textAlign = 'right';
  ctx.fillText(
    `${summary.uniqueArtists} artists · ${summary.uniqueAlbums} albums`,
    dims.width - pad,
    footerBottomY,
  );
}
