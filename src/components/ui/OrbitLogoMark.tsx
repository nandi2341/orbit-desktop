import { useId } from 'react';
import { cn } from '../../utils/cn.ts';

export interface OrbitLogoMarkProps {
  size?: number;
  className?: string;
  /** Accessible title; omit when the mark is decorative beside a text label. */
  title?: string;
  /** CSS color token or value for the orbiting satellite dot. */
  dotFill?: string;
}

/**
 * Inline Orbital Core brand mark mirroring `public/branding/orbit-core-mark.svg`.
 * Uses `currentColor` for the core and ring so Dark/Light theme tokens apply directly,
 * and unique mask IDs per mount so multiple instances never collide in the DOM.
 */
export function OrbitLogoMark({
  size = 18,
  className,
  title,
  dotFill = 'var(--color-accent-secondary)',
}: OrbitLogoMarkProps) {
  const rawId = useId();
  const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '');
  const backMaskId = `orbit-mark-back-${safeId}`;
  const coreMaskId = `orbit-mark-core-${safeId}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <defs>
        <mask id={backMaskId}>
          <rect x="0" y="0" width="64" height="64" fill="#FFFFFF" />
          <circle cx="32" cy="32" r="14" fill="#000000" />
        </mask>
        <mask id={coreMaskId}>
          <rect x="0" y="0" width="64" height="64" fill="#FFFFFF" />
          <g transform="rotate(-42 32 32)">
            <path
              d="M 54.5 32 A 22.5 7.25 0 0 1 9.5 32"
              fill="none"
              stroke="#000000"
              strokeWidth="6.2"
              strokeLinecap="round"
            />
          </g>
        </mask>
      </defs>

      <g transform="rotate(-42 32 32)" mask={`url(#${backMaskId})`}>
        <path
          d="M 9.5 32 A 22.5 7.25 0 0 1 54.5 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      </g>

      <circle cx="32" cy="32" r="11.5" fill="currentColor" mask={`url(#${coreMaskId})`} />

      <g transform="rotate(-42 32 32)">
        <path
          d="M 54.5 32 A 22.5 7.25 0 0 1 9.5 32"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle cx="50.4" cy="27.8" r="3.4" fill={dotFill} />
      </g>
    </svg>
  );
}
