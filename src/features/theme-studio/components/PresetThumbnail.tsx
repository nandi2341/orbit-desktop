import { useId } from 'react';
import type { ThemePreset } from '../themePresets.ts';

export interface PresetThumbnailProps {
  preset: ThemePreset;
  className?: string;
}

/**
 * Lightweight inline SVG landscape artwork per preset theme.
 * Zero external image requests and zero blur filters for iGPU efficiency.
 */
export function PresetThumbnail({ preset, className }: PresetThumbnailProps) {
  const uid = useId().replace(/:/g, '');
  const skyId = `orbit-sky-${uid}`;
  const glowId = `orbit-glow-${uid}`;
  const [c0, c1, c2, c3] = preset.backdropStops;

  return (
    <svg
      viewBox="0 0 240 112"
      preserveAspectRatio="xMidYMid slice"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={skyId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c0} />
          <stop offset="58%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>
        <radialGradient id={glowId} cx="52%" cy="46%" r="48%">
          <stop offset="0%" stopColor={preset.defaultAccent} stopOpacity="0.48" />
          <stop offset="100%" stopColor={preset.defaultAccent} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="240" height="112" fill={`url(#${skyId})`} />
      <rect width="240" height="112" fill={`url(#${glowId})`} />

      {preset.id === 'deep-space' ? (
        <g>
          <circle
            cx="120"
            cy="46"
            r="26"
            fill={c0}
            stroke={preset.defaultAccent}
            strokeWidth="2.5"
            strokeOpacity="0.85"
          />
          <circle cx="120" cy="46" r="22" fill={c0} />
          <circle cx="38" cy="24" r="1.1" fill={preset.secondaryAccent} fillOpacity="0.7" />
          <circle cx="72" cy="18" r="0.9" fill={preset.defaultAccent} fillOpacity="0.8" />
          <circle cx="182" cy="20" r="1.2" fill={preset.secondaryAccent} fillOpacity="0.75" />
          <circle cx="206" cy="34" r="0.9" fill={preset.defaultAccent} fillOpacity="0.65" />
        </g>
      ) : null}

      {preset.id === 'aurora' ? (
        <g opacity="0.72">
          <path
            d="M0 38 C45 14, 92 52, 138 22 C178 0, 212 30, 240 16 L240 58 C205 46, 175 28, 135 50 C92 70, 48 34, 0 56 Z"
            fill={preset.defaultAccent}
            fillOpacity="0.28"
          />
          <path
            d="M0 44 C52 20, 96 58, 148 26 C188 4, 218 36, 240 24 L240 36 C214 48, 182 22, 144 42 C94 68, 52 34, 0 54 Z"
            fill={preset.secondaryAccent}
            fillOpacity="0.34"
          />
        </g>
      ) : null}

      {preset.id === 'sunset' ? (
        <circle cx="118" cy="54" r="16" fill={preset.defaultAccent} fillOpacity="0.82" />
      ) : null}

      {/* Distant mountain ridge */}
      <path
        d="M0 84 L32 62 L58 72 L96 48 L128 68 L162 46 L196 66 L222 54 L240 66 L240 112 L0 112 Z"
        fill={c3}
        fillOpacity={preset.baseMode === 'light' ? '0.68' : '0.78'}
      />

      {/* Foreground silhouette ridge */}
      <path
        d="M0 94 L28 76 L56 88 L88 68 L122 86 L154 70 L188 86 L218 72 L240 84 L240 112 L0 112 Z"
        fill={c0}
        fillOpacity={preset.baseMode === 'light' ? '0.52' : '0.94'}
      />
    </svg>
  );
}
