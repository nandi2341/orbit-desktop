import { useState, type CSSProperties } from 'react';
import {
  BarChart2,
  Calendar,
  Check,
  CheckSquare,
  FileText,
  Heart,
  LayoutGrid,
  Monitor,
  Music,
  Play,
  Settings,
  SkipBack,
  SkipForward,
  Timer,
  Volume2,
} from 'lucide-react';
import { Badge, OrbitLogoMark } from '../../../components/ui/index.ts';
import type { ThemeColorTokenKey } from '../../../types/theme.ts';
import type { ThemePreset } from '../themePresets.ts';

export type PreviewViewMode = 'dashboard' | 'focus' | 'music';

export interface ThemeLivePreviewProps {
  themeName: string;
  isDirty: boolean;
  preset: ThemePreset;
  resolvedTokens: Record<ThemeColorTokenKey, string>;
  mountainBackdrop: boolean;
}

/**
 * Isolated miniature ORBIT workspace preview driven purely by inline CSS custom properties
 * from the active draft theme. Does not mutate document root until Apply theme is clicked.
 */
export function ThemeLivePreview({
  themeName,
  isDirty,
  preset,
  resolvedTokens,
  mountainBackdrop,
}: ThemeLivePreviewProps) {
  const [previewMode, setPreviewMode] = useState<PreviewViewMode>('dashboard');

  const previewStyle = Object.fromEntries(
    Object.entries(resolvedTokens),
  ) as CSSProperties;

  const [c0, c1, c2] = preset.backdropStops;

  return (
    <section className="rounded-xl border border-border-subtle bg-surface p-4">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Monitor size={15} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <span className="text-sm font-semibold text-text-primary">Live preview</span>
          <span
            className="h-1.5 w-1.5 rounded-pill"
            style={{
              backgroundColor: isDirty
                ? 'var(--color-status-warning)'
                : 'var(--color-status-ready)',
            }}
            aria-label={isDirty ? 'Unsaved draft changes' : 'Matches active theme'}
          />
        </div>

        <label className="sr-only" htmlFor="theme-live-preview-select">
          Preview screen
        </label>
        <select
          id="theme-live-preview-select"
          value={previewMode}
          onChange={(e) => setPreviewMode(e.target.value as PreviewViewMode)}
          className="h-7 rounded-md border border-border bg-bg px-2 text-xs font-medium text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
        >
          <option value="dashboard">Dashboard</option>
          <option value="focus">Focus</option>
          <option value="music">Music</option>
        </select>
      </div>

      {/* Isolated Miniature Workspace */}
      <div
        style={{
          ...previewStyle,
          backgroundColor: 'var(--color-bg)',
          color: 'var(--color-text-primary)',
          borderColor: 'var(--color-border-strong)',
        }}
        className="relative flex overflow-hidden rounded-lg border select-none"
        aria-label={`Live preview of ${themeName} showing ${previewMode}`}
      >
        {/* Mini Sidebar */}
        <div
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border-subtle)',
          }}
          className="flex w-10 shrink-0 flex-col items-center justify-between border-r py-2.5"
        >
          <div className="flex flex-col items-center gap-2">
            <span
              style={{ color: 'var(--color-text-primary)' }}
              className="mb-1 inline-flex h-6 w-6 items-center justify-center"
            >
              <OrbitLogoMark size={16} />
            </span>
            {[
              { icon: LayoutGrid, active: previewMode === 'dashboard' },
              { icon: FileText, active: false },
              { icon: CheckSquare, active: false },
              { icon: Calendar, active: false },
              { icon: Music, active: previewMode === 'music' },
              { icon: Timer, active: previewMode === 'focus' },
              { icon: BarChart2, active: false },
            ].map((item, idx) => {
              const Icon = item.icon;
              return (
                <span
                  key={idx}
                  style={{
                    backgroundColor: item.active ? 'var(--color-accent-soft)' : 'transparent',
                    color: item.active ? 'var(--color-accent)' : 'var(--color-text-muted)',
                    borderColor: item.active ? 'var(--color-accent-border)' : 'transparent',
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-sm border"
                >
                  <Icon size={12} strokeWidth={1.8} aria-hidden="true" />
                </span>
              );
            })}
          </div>
          <Settings
            size={12}
            strokeWidth={1.8}
            style={{ color: 'var(--color-text-muted)' }}
            aria-hidden="true"
          />
        </div>

        {/* Mini Workspace Canvas */}
        <div className="relative flex min-w-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
          {mountainBackdrop ? (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-28"
              style={{
                background: `linear-gradient(180deg, ${c2}66 0%, ${c1}33 55%, ${c0}00 100%)`,
              }}
            />
          ) : null}

          {/* Mini Orbit Bar Pill */}
          <div className="relative z-10 flex justify-center">
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border-strong)',
                color: 'var(--color-text-primary)',
              }}
              className="inline-flex items-center gap-2 rounded-pill border px-2.5 py-0.5 text-[10px]"
            >
              <OrbitLogoMark size={10} />
              <span style={{ color: 'var(--color-text-secondary)' }}>Ready</span>
              <span
                style={{ color: 'var(--color-accent)' }}
                className="font-mono font-medium tabular-nums"
              >
                25:00
              </span>
            </div>
          </div>

          {previewMode === 'dashboard' ? (
            <>
              <div className="relative z-10 text-sm font-semibold tracking-[-0.01em]">
                Good morning.
              </div>
              <div className="relative z-10 grid grid-cols-2 gap-2">
                {/* Focus Mini Card */}
                <div
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border-subtle)',
                  }}
                  className="flex flex-col items-center justify-between gap-2 rounded-lg border p-2.5"
                >
                  <div className="flex w-full items-center gap-1 text-[10px] font-medium">
                    <Timer
                      size={10}
                      style={{ color: 'var(--color-accent)' }}
                      aria-hidden="true"
                    />
                    <span>Focus Timer</span>
                  </div>
                  <div className="relative flex h-16 w-16 items-center justify-center">
                    <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90" aria-hidden="true">
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="var(--color-surface-elevated)"
                        strokeWidth="4"
                      />
                      <circle
                        cx="32"
                        cy="32"
                        r="26"
                        fill="none"
                        stroke="var(--color-accent)"
                        strokeWidth="4"
                        strokeDasharray="163"
                        strokeDashoffset="32"
                        strokeLinecap="round"
                      />
                    </svg>
                    <div className="absolute flex flex-col items-center leading-none">
                      <span className="font-mono text-[11px] font-semibold tabular-nums">
                        25:00
                      </span>
                      <span
                        className="mt-0.5 text-[8px]"
                        style={{ color: 'var(--color-text-muted)' }}
                      >
                        Ready
                      </span>
                    </div>
                  </div>
                  <span
                    style={{
                      backgroundColor: 'var(--color-accent)',
                      color: 'var(--color-text-on-accent)',
                    }}
                    className="inline-flex w-full items-center justify-center gap-1 rounded-sm py-1 text-[9px] font-semibold"
                  >
                    <Play size={8} fill="currentColor" aria-hidden="true" />
                    <span>Start focus</span>
                  </span>
                </div>

                {/* Habits Mini Card */}
                <div
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border-subtle)',
                  }}
                  className="flex flex-col justify-between gap-1.5 rounded-lg border p-2.5"
                >
                  <div className="flex items-center gap-1 text-[10px] font-medium">
                    <BarChart2
                      size={10}
                      style={{ color: 'var(--color-accent)' }}
                      aria-hidden="true"
                    />
                    <span>Today&apos;s habits</span>
                  </div>
                  <div className="flex flex-col gap-1.5 text-[9px]">
                    {[
                      { label: 'Drink water', done: true },
                      { label: 'Read 20 min', done: true },
                      { label: 'Evening walk', done: false },
                    ].map((h) => (
                      <div key={h.label} className="flex items-center justify-between gap-1">
                        <span
                          className="truncate"
                          style={{
                            color: h.done
                              ? 'var(--color-text-primary)'
                              : 'var(--color-text-secondary)',
                          }}
                        >
                          {h.label}
                        </span>
                        <span
                          style={{
                            backgroundColor: h.done ? 'var(--color-accent)' : 'transparent',
                            borderColor: h.done
                              ? 'var(--color-accent)'
                              : 'var(--color-border-strong)',
                            color: 'var(--color-text-on-accent)',
                          }}
                          className="inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-pill border"
                        >
                          {h.done ? <Check size={8} strokeWidth={3} aria-hidden="true" /> : null}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-col gap-1 pt-0.5">
                    <span
                      className="text-[8px]"
                      style={{ color: 'var(--color-text-muted)' }}
                    >
                      2 of 3 completed
                    </span>
                    <div
                      className="h-1 w-full overflow-hidden rounded-pill"
                      style={{ backgroundColor: 'var(--color-surface-elevated)' }}
                    >
                      <div
                        className="h-full w-2/3 rounded-pill"
                        style={{ backgroundColor: 'var(--color-accent)' }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </>
          ) : previewMode === 'focus' ? (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border-subtle)',
              }}
              className="relative z-10 flex flex-col items-center gap-2.5 rounded-lg border p-4"
            >
              <span
                className="text-[10px] font-medium"
                style={{ color: 'var(--color-text-secondary)' }}
              >
                Deep Work Session
              </span>
              <div className="relative flex h-24 w-24 items-center justify-center">
                <svg viewBox="0 0 80 80" className="h-24 w-24 -rotate-90" aria-hidden="true">
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="var(--color-surface-elevated)"
                    strokeWidth="5"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    stroke="var(--color-accent)"
                    strokeWidth="5"
                    strokeDasharray="213"
                    strokeDashoffset="52"
                    strokeLinecap="round"
                  />
                </svg>
                <div className="absolute flex flex-col items-center">
                  <span className="font-mono text-sm font-semibold tabular-nums">18:42</span>
                  <span
                    className="text-[8px]"
                    style={{ color: 'var(--color-text-muted)' }}
                  >
                    Focusing
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span
                  style={{
                    backgroundColor: 'var(--color-accent)',
                    color: 'var(--color-text-on-accent)',
                  }}
                  className="rounded-sm px-3 py-1 text-[9px] font-semibold"
                >
                  Pause
                </span>
                <span
                  style={{
                    backgroundColor: 'var(--color-surface-elevated)',
                    color: 'var(--color-text-secondary)',
                  }}
                  className="rounded-sm px-2.5 py-1 text-[9px] font-medium"
                >
                  Reset
                </span>
              </div>
            </div>
          ) : (
            <div
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border-subtle)',
              }}
              className="relative z-10 flex flex-col gap-2 rounded-lg border p-3"
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-md"
                  style={{
                    background: `linear-gradient(135deg, ${c1}, ${resolvedTokens['--color-accent']})`,
                  }}
                >
                  <Music
                    size={16}
                    style={{ color: 'var(--color-text-on-accent)' }}
                    aria-hidden="true"
                  />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">Blue Hour</div>
                  <div
                    className="truncate text-[9px]"
                    style={{ color: 'var(--color-text-secondary)' }}
                  >
                    Sora Vale · Nightfall
                  </div>
                </div>
              </div>
              <div className="flex flex-col gap-1 pt-1">
                {['Harbor Lights', 'Quiet Drift', 'Morning Signal'].map((track, idx) => (
                  <div
                    key={track}
                    style={{
                      backgroundColor:
                        idx === 0 ? 'var(--color-accent-soft)' : 'transparent',
                      color:
                        idx === 0
                          ? 'var(--color-text-primary)'
                          : 'var(--color-text-secondary)',
                    }}
                    className="flex items-center justify-between rounded-sm px-2 py-1 text-[9px]"
                  >
                    <span className="truncate">{track}</span>
                    <span
                      className="font-mono text-[8px] tabular-nums"
                      style={{ color: 'var(--color-text-muted)' }}
                    >
                      3:{12 + idx * 14}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Mini Bottom Player Bar */}
          <div
            style={{
              backgroundColor: 'var(--color-surface)',
              borderColor: 'var(--color-border-subtle)',
            }}
            className="relative z-10 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="h-6 w-6 shrink-0 rounded-sm"
                style={{
                  background: `linear-gradient(135deg, ${c2}, ${resolvedTokens['--color-accent']})`,
                }}
                aria-hidden="true"
              />
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[10px] font-semibold">Blue Hour</div>
                <div
                  className="truncate text-[8px]"
                  style={{ color: 'var(--color-text-secondary)' }}
                >
                  Sora Vale
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <SkipBack size={10} aria-hidden="true" />
              <span
                style={{
                  backgroundColor: 'var(--color-accent)',
                  color: 'var(--color-text-on-accent)',
                }}
                className="inline-flex h-5 w-5 items-center justify-center rounded-pill"
              >
                <Play size={9} fill="currentColor" aria-hidden="true" />
              </span>
              <SkipForward size={10} aria-hidden="true" />
            </div>
            <div className="hidden shrink-0 items-center gap-1.5 sm:flex">
              <Heart
                size={10}
                style={{ color: 'var(--color-text-muted)' }}
                aria-hidden="true"
              />
              <Volume2
                size={10}
                style={{ color: 'var(--color-text-muted)' }}
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Preview Footer Meta */}
      <div className="mt-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-xs font-semibold text-text-primary">
            {themeName}
          </span>
          <Badge tone={isDirty ? 'warning' : 'accent'}>
            {isDirty ? 'Unsaved' : 'Active'}
          </Badge>
        </div>
        <span className="text-[11px] text-text-muted">Isolated draft</span>
      </div>
    </section>
  );
}
