/**
 * Lightweight inline SVG horizon backdrop consuming semantic CSS variables only.
 * Controlled globally via `data-mountain-backdrop` on `document.documentElement`.
 * Zero external requests and zero `backdrop-filter: blur()`.
 */
export function MountainBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="orbit-mountain-backdrop pointer-events-none fixed inset-x-0 top-0 z-0 h-[280px] overflow-hidden select-none"
    >
      <div
        className="absolute inset-0"
        style={{
          background:
            'linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 18%, var(--color-bg)) 0%, color-mix(in srgb, var(--color-accent-secondary) 10%, var(--color-bg)) 48%, transparent 100%)',
        }}
      />
      <svg
        viewBox="0 0 1440 280"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 h-full w-full"
      >
        <path
          d="M0 176 L110 128 L230 156 L360 98 L490 146 L630 88 L760 132 L890 92 L1040 144 L1180 100 L1320 140 L1440 112 L1440 280 L0 280 Z"
          fill="var(--color-surface-elevated)"
          fillOpacity="0.42"
        />
        <path
          d="M0 208 L150 154 L290 186 L430 138 L580 182 L730 142 L880 184 L1030 136 L1190 176 L1330 148 L1440 174 L1440 280 L0 280 Z"
          fill="var(--color-surface)"
          fillOpacity="0.62"
        />
        <path
          d="M0 242 L180 198 L340 226 L520 190 L690 224 L860 194 L1060 228 L1240 196 L1440 222 L1440 280 L0 280 Z"
          fill="var(--color-bg)"
          fillOpacity="0.92"
        />
      </svg>
    </div>
  );
}
