import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AudioWaveform,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Clock,
  Eye,
  FileText,
  Folder,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Maximize2,
  Monitor,
  Moon,
  Music,
  Play,
  RotateCcw,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Timer,
  Volume2,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { Button, OrbitLogoMark } from '../../../components/ui/index.ts';
import {
  buildOrbitBarSurfaceStyle,
  getModuleEntry,
  getOrbitBarCompactHeightClass,
  ORBIT_BAR_PRESETS,
  resolveCompactModules,
} from '../../orbit-bar/orbitBarConfig.ts';
import {
  getDisplayThemeName,
  resolveEffectiveMode,
  resolvePresetForSelection,
  useThemeStore,
} from '../../../stores/themeStore.ts';
import { resolveThemeTokens } from '../../theme-studio/themePresets.ts';
import type {
  OrbitBarConfig,
  OrbitBarPositionAnchor,
  OrbitBarPresetId,
} from '../../../types/orbitBar.ts';
import { cn } from '../../../utils/cn.ts';

export interface OrbitBarLivePreviewProps {
  draftConfig: OrbitBarConfig;
  isDirty: boolean;
  saving: boolean;
  justApplied: boolean;
  onSelectPreset: (presetId: OrbitBarPresetId) => void;
  onReset: () => void;
  onApply: () => void;
}

const ANCHOR_LABELS: Record<OrbitBarPositionAnchor, string> = {
  'top-left': 'Top Left',
  'top-center': 'Top Center',
  'top-right': 'Top Right',
};

const PRESET_ICONS: Record<OrbitBarPresetId, typeof CircleDashed> = {
  minimal: CircleDashed,
  productivity: Zap,
  media: AudioWaveform,
  full: LayoutGrid,
  custom: SlidersHorizontal,
};

const PREVIEW_TIME = '14:08';
const PREVIEW_DATE = 'Fri, January 1';
const PREVIEW_FOCUS_REMAINING = '24:44';

function PreviewDesktopCanvas({
  config,
  previewMode,
  overrideThemeTokens,
  appReduceTransparency,
  compactStage = false,
}: {
  config: OrbitBarConfig;
  previewMode: 'compact' | 'expanded';
  overrideThemeTokens?: Record<string, string>;
  appReduceTransparency: boolean;
  compactStage?: boolean;
}) {
  const surfaceStyle = useMemo(
    () =>
      buildOrbitBarSurfaceStyle(config, {
        appReduceTransparency,
        overrideThemeTokens,
        isExpanded: previewMode === 'expanded',
      }),
    [config, appReduceTransparency, overrideThemeTokens, previewMode],
  );

  const compactResolved = useMemo(
    () =>
      resolveCompactModules(config, {
        focusTimerState: 'paused',
        isMusicActive: false,
        hasTrack: true,
        hasUnreadNotifications: true,
      }),
    [config],
  );

  const focusModule = getModuleEntry(config, 'focus');
  const musicModule = getModuleEntry(config, 'music');
  const dateTimeModule = getModuleEntry(config, 'datetime');
  const tasksModule = getModuleEntry(config, 'tasks');
  const calendarModule = getModuleEntry(config, 'calendar');
  const notificationsModule = getModuleEntry(config, 'notifications');
  const systemModule = getModuleEntry(config, 'system');
  const logoModule = getModuleEntry(config, 'logo');

  const showFocusCard = focusModule.enabled && config.integration.focusShowTimer;
  const showMusicCard = musicModule.enabled && config.integration.musicShowIndicator;
  const showDateTime = dateTimeModule.enabled;
  const showTasks = tasksModule.enabled && config.integration.tasksTodaySummary;
  const showCalendarStrip = calendarModule.enabled && config.integration.calendarNextEvent;
  const showNotificationsStrip =
    notificationsModule.enabled && config.integration.notificationsShowIndicator;
  const showSystemStrip = systemModule.enabled;
  const showWidgetsFooter =
    config.integration.widgetsManageActive ||
    config.integration.widgetsShowHideAll ||
    config.integration.widgetsArrangeDesktop;

  const anchorJustify =
    config.position.anchor === 'top-left'
      ? 'justify-start'
      : config.position.anchor === 'top-right'
        ? 'justify-end'
        : 'justify-center';

  const scaledOffsetX = Math.max(-90, Math.min(90, Math.round(config.position.horizontalOffset * 0.28)));
  const scaledOffsetY = Math.max(0, Math.min(48, Math.round(config.position.verticalOffset * 0.65)));
  const compactModeSize = config.behavior.compactVisualMode;

  return (
    <div
      className={cn(
        'relative flex w-full flex-col overflow-hidden rounded-lg border border-border-subtle bg-bg',
        compactStage ? 'min-h-[340px]' : 'min-h-[420px]',
      )}
    >
      {/* Subtle layered night ridge backdrop using semantic tokens (no external assets, no blur) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 0%, color-mix(in srgb, var(--color-accent) 18%, transparent), transparent 62%), linear-gradient(180deg, color-mix(in srgb, var(--color-surface-elevated) 46%, var(--color-bg)) 0%, var(--color-bg) 72%)',
        }}
      />
      <svg
        viewBox="0 0 600 220"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 bottom-9 left-0 h-[150px] w-full opacity-55"
      >
        <path
          d="M0 175 L85 112 L175 152 L285 68 L395 144 L488 92 L600 158 L600 220 L0 220 Z"
          fill="var(--color-surface-elevated)"
          fillOpacity="0.48"
        />
        <path
          d="M0 198 L120 142 L240 182 L355 118 L470 166 L600 132 L600 220 L0 220 Z"
          fill="var(--color-surface)"
          fillOpacity="0.82"
        />
      </svg>

      {/* Positioned preview bar */}
      <div
        className={cn(
          'relative z-10 flex w-full flex-1 px-4 pt-3 pb-14',
          anchorJustify,
          previewMode === 'compact' ? 'items-start' : 'items-start',
        )}
      >
        <div
          style={{
            transform: `translate(${scaledOffsetX}px, ${scaledOffsetY}px)`,
          }}
          className={cn(
            'max-w-full transition-transform duration-[var(--duration-fast)]',
            previewMode === 'expanded' && 'w-full max-w-[392px]',
          )}
        >
          {previewMode === 'compact' ? (
            <div
              style={surfaceStyle}
              className={cn(
                'inline-flex max-w-full items-center border-border-strong text-xs text-text-primary',
                getOrbitBarCompactHeightClass(config.appearance.barSize),
              )}
            >
              {compactResolved.showLogo ? (
                <OrbitLogoMark size={16} className="shrink-0 text-text-primary" />
              ) : null}

              {compactResolved.items.map((item) => {
                const isCompactItem = item.mode === 'compact';
                if (item.id === 'focus') {
                  return (
                    <span
                      key={item.id}
                      className="flex shrink-0 items-center gap-1.5 border-l border-border-subtle pl-2"
                    >
                      <Timer size={12} strokeWidth={1.9} className="text-accent-secondary" aria-hidden="true" />
                      {config.integration.focusSessionStatus && !isCompactItem ? (
                        <span className="font-semibold text-warning">Paused</span>
                      ) : null}
                      {config.integration.focusRemainingTime ? (
                        <span className="font-semibold text-warning tabular-nums">
                          {PREVIEW_FOCUS_REMAINING}
                        </span>
                      ) : null}
                    </span>
                  );
                }
                if (item.id === 'music') {
                  return (
                    <span
                      key={item.id}
                      className="flex min-w-0 items-center gap-1.5 border-l border-border-subtle pl-2"
                    >
                      <Music size={12} strokeWidth={1.9} className="shrink-0 text-accent" aria-hidden="true" />
                      {config.integration.musicCurrentTrack && !isCompactItem ? (
                        <span className="truncate text-text-secondary">A Moment Apart</span>
                      ) : null}
                    </span>
                  );
                }
                if (item.id === 'datetime') {
                  return (
                    <span
                      key={item.id}
                      className="flex shrink-0 items-center gap-1 border-l border-border-subtle pl-2 tabular-nums"
                    >
                      <Clock size={12} strokeWidth={1.9} className="text-text-muted" aria-hidden="true" />
                      <span className="font-semibold">{PREVIEW_TIME}</span>
                    </span>
                  );
                }
                if (item.id === 'tasks') {
                  return (
                    <span
                      key={item.id}
                      className="flex shrink-0 items-center gap-1 border-l border-border-subtle pl-2 tabular-nums"
                    >
                      <CheckSquare size={12} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
                      <span>2/6</span>
                    </span>
                  );
                }
                if (item.id === 'calendar') {
                  return (
                    <span
                      key={item.id}
                      className="flex min-w-0 items-center gap-1 border-l border-border-subtle pl-2"
                    >
                      <Calendar size={12} strokeWidth={1.9} className="shrink-0 text-accent-secondary" aria-hidden="true" />
                      <span className="truncate text-text-secondary">
                        {isCompactItem ? '15:00' : 'Design sync'}
                      </span>
                    </span>
                  );
                }
                if (item.id === 'notifications') {
                  return (
                    <span
                      key={item.id}
                      className="flex shrink-0 items-center gap-1 border-l border-border-subtle pl-2"
                    >
                      <Bell size={12} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
                      {!isCompactItem ? <span className="tabular-nums">2</span> : null}
                    </span>
                  );
                }
                return (
                  <span
                    key={item.id}
                    className="flex shrink-0 items-center gap-1 border-l border-border-subtle pl-2 tabular-nums"
                  >
                    <Activity size={12} strokeWidth={1.9} className="text-ready" aria-hidden="true" />
                    {!isCompactItem ? <span>CPU 18%</span> : null}
                  </span>
                );
              })}

              <ChevronDown size={13} strokeWidth={2} className="ml-0.5 shrink-0 text-text-muted" aria-hidden="true" />
            </div>
          ) : (
            <div
              style={surfaceStyle}
              className="flex w-full flex-col gap-2.5 border-border-strong p-3.5 text-text-primary"
            >
              {/* Header row */}
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  {logoModule.enabled ? (
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-accent-secondary-border bg-accent-secondary-soft text-text-primary">
                      <OrbitLogoMark size={18} />
                    </span>
                  ) : null}
                  {showDateTime ? (
                    <div className="min-w-0 leading-tight">
                      <div className="text-[15px] font-bold tracking-[-0.02em] text-text-primary tabular-nums">
                        {PREVIEW_TIME}
                      </div>
                      <div className="truncate text-[10px] text-text-muted">
                        {PREVIEW_DATE}
                      </div>
                    </div>
                  ) : null}
                </div>

                {showTasks ? (
                  <div className="flex min-w-0 flex-1 flex-col gap-1 px-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="truncate text-text-secondary">Tasks done today</span>
                      <span className="shrink-0 font-semibold text-accent tabular-nums">
                        2 / 6
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-pill bg-surface-elevated">
                      <div className="h-full w-1/3 rounded-pill bg-accent" />
                    </div>
                  </div>
                ) : null}

                <span
                  aria-hidden="true"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-pill border border-border-subtle bg-bg text-text-secondary"
                >
                  <ChevronUp size={13} strokeWidth={2} />
                </span>
              </div>

              {/* Focus & Music cards */}
              {showFocusCard || showMusicCard ? (
                <div
                  className={cn(
                    'grid gap-2.5',
                    showFocusCard && showMusicCard && !compactModeSize
                      ? 'grid-cols-2'
                      : 'grid-cols-1',
                  )}
                >
                  {showFocusCard ? (
                    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-subtle bg-bg/70 p-2.5">
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-text-primary">
                          <Timer size={12} strokeWidth={1.9} className="text-accent-secondary" aria-hidden="true" />
                          <span>Focus</span>
                        </span>
                        {config.integration.focusSessionStatus ? (
                          <span className="inline-flex items-center gap-1 text-warning">
                            <span className="h-1.5 w-1.5 rounded-pill bg-warning" aria-hidden="true" />
                            <span>Paused</span>
                          </span>
                        ) : null}
                      </div>

                      {config.integration.focusRemainingTime ? (
                        <div className="text-center text-2xl leading-none font-bold tracking-[-0.03em] text-text-primary tabular-nums">
                          {PREVIEW_FOCUS_REMAINING}
                        </div>
                      ) : null}

                      {!compactModeSize ? (
                        <div className="grid grid-cols-3 gap-1 rounded-sm border border-border-subtle bg-surface p-0.5 text-[10px]">
                          <span className="rounded-sm bg-accent-soft py-0.5 text-center font-semibold text-accent">
                            25m
                          </span>
                          <span className="py-0.5 text-center text-text-muted">45m</span>
                          <span className="py-0.5 text-center text-text-muted">60m</span>
                        </div>
                      ) : null}

                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-accent text-[11px] font-semibold text-text-on-accent">
                          <Play size={11} strokeWidth={2.3} aria-hidden="true" />
                          <span>Resume</span>
                        </span>
                        <span className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-surface text-text-secondary">
                          <RotateCcw size={11} strokeWidth={2} aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  ) : null}

                  {showMusicCard ? (
                    <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-border-subtle bg-bg/70 p-2.5">
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-text-primary">
                          <Music size={12} strokeWidth={1.9} className="text-accent" aria-hidden="true" />
                          <span>Music</span>
                        </span>
                        {config.integration.musicPlaybackState ? (
                          <span className="text-text-muted">Paused</span>
                        ) : null}
                      </div>

                      {config.integration.musicCurrentTrack ? (
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-accent"
                          >
                            <Music size={14} strokeWidth={1.8} />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[11px] font-semibold text-text-primary">
                              A Moment Apart
                            </div>
                            <div className="truncate text-[10px] text-text-muted">ODESZA</div>
                          </div>
                        </div>
                      ) : null}

                      {config.integration.musicQuickControls ? (
                        <>
                          <div className="flex items-center justify-center gap-2.5 py-0.5">
                            <SkipBack size={12} strokeWidth={1.9} className="text-text-secondary" aria-hidden="true" />
                            <span className="inline-flex h-7 w-7 items-center justify-center rounded-pill bg-accent text-text-on-accent">
                              <Play size={12} strokeWidth={2.3} aria-hidden="true" />
                            </span>
                            <SkipForward size={12} strokeWidth={1.9} className="text-text-secondary" aria-hidden="true" />
                          </div>

                          <div className="flex items-center gap-1.5 text-[10px] text-text-muted">
                            <Volume2 size={11} strokeWidth={1.85} aria-hidden="true" />
                            <span className="h-1 flex-1 overflow-hidden rounded-pill bg-surface-elevated">
                              <span className="block h-full w-[65%] rounded-pill bg-accent-secondary" />
                            </span>
                            <span className="tabular-nums">65%</span>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Optional integration strips */}
              {showCalendarStrip || showNotificationsStrip || showSystemStrip ? (
                <div className="flex flex-wrap items-center gap-2 rounded-md border border-border-subtle bg-bg/60 px-2.5 py-1.5 text-[10px] text-text-secondary">
                  {showCalendarStrip ? (
                    <span className="inline-flex items-center gap-1">
                      <Calendar size={11} strokeWidth={1.85} className="text-accent-secondary" aria-hidden="true" />
                      <span>Next: Design review 15:00</span>
                    </span>
                  ) : null}
                  {showNotificationsStrip ? (
                    <span className="inline-flex items-center gap-1">
                      <Bell size={11} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
                      <span>2 unread</span>
                    </span>
                  ) : null}
                  {showSystemStrip ? (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Activity size={11} strokeWidth={1.85} className="text-ready" aria-hidden="true" />
                      <span>CPU 18% · RAM 54% (sample)</span>
                    </span>
                  ) : null}
                </div>
              ) : null}

              {/* Quick actions row */}
              <div className="grid grid-cols-4 gap-1 border-t border-border-subtle pt-2 text-[10px] text-text-secondary">
                <div className="flex flex-col items-center gap-1 py-0.5">
                  <FileText size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span className="truncate">Create note</span>
                </div>
                <div className="flex flex-col items-center gap-1 py-0.5">
                  <CheckSquare size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span className="truncate">Add task</span>
                </div>
                <div
                  className={cn(
                    'flex flex-col items-center gap-1 py-0.5',
                    !config.integration.calendarShortcutAccess && 'opacity-35',
                  )}
                >
                  <Calendar size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span className="truncate">Calendar</span>
                </div>
                <div className="flex flex-col items-center gap-1 py-0.5">
                  <LayoutDashboard size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span className="truncate">Dashboard</span>
                </div>
              </div>

              {/* Widget Center footer strip */}
              {showWidgetsFooter ? (
                <div className="flex items-center justify-between gap-2 border-t border-border-subtle pt-2 text-[10px]">
                  {config.integration.widgetsManageActive ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-accent">
                      <LayoutGrid size={12} strokeWidth={1.9} aria-hidden="true" />
                      <span>Manage Widgets</span>
                    </span>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2 text-text-muted">
                    {config.integration.widgetsShowHideAll ? (
                      <Eye size={12} strokeWidth={1.85} aria-hidden="true" />
                    ) : null}
                    {config.integration.widgetsArrangeDesktop ? (
                      <Layers size={12} strokeWidth={1.85} aria-hidden="true" />
                    ) : null}
                    <Monitor size={12} strokeWidth={1.85} aria-hidden="true" />
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {/* Simulated taskbar */}
      <div
        aria-hidden="true"
        className="absolute right-0 bottom-0 left-0 z-10 flex h-9 items-center justify-between border-t border-border-subtle bg-surface/90 px-3 text-[10px] text-text-secondary"
      >
        <span className="w-12" />
        <div className="flex items-center gap-3">
          <LayoutGrid size={12} strokeWidth={1.85} />
          <Search size={12} strokeWidth={1.85} />
          <Folder size={12} strokeWidth={1.85} />
          <OrbitLogoMark size={13} className="text-accent" />
        </div>
        <div className="flex items-center gap-2 tabular-nums">
          <Wifi size={11} strokeWidth={1.85} />
          <Volume2 size={11} strokeWidth={1.85} />
          <span>{PREVIEW_TIME}</span>
        </div>
      </div>
    </div>
  );
}

export function OrbitBarLivePreview({
  draftConfig,
  isDirty,
  saving,
  justApplied,
  onSelectPreset,
  onReset,
  onApply,
}: OrbitBarLivePreviewProps) {
  const [previewMode, setPreviewMode] = useState<'compact' | 'expanded'>('expanded');
  const [fullscreenOpen, setFullscreenOpen] = useState(false);

  const customThemes = useThemeStore((s) => s.customThemes);
  const appThemeMode = useThemeStore((s) => s.themeMode);
  const appActiveThemeId = useThemeStore((s) => s.activeThemeId);
  const appReduceTransparency = useThemeStore((s) => s.reduceTransparency);

  const effectiveThemeId =
    draftConfig.appearance.themeOverride === 'follow-app'
      ? appActiveThemeId
      : draftConfig.appearance.themeOverride;

  const themeDisplayName = useMemo(
    () => getDisplayThemeName(effectiveThemeId, customThemes),
    [effectiveThemeId, customThemes],
  );

  const overrideThemeTokens = useMemo(() => {
    if (draftConfig.appearance.themeOverride === 'follow-app') {
      return undefined;
    }
    const preset = resolvePresetForSelection(
      appThemeMode,
      draftConfig.appearance.themeOverride,
      customThemes,
    );
    const custom = customThemes.find((t) => t.id === draftConfig.appearance.themeOverride);
    const effectiveMode = resolveEffectiveMode(
      appThemeMode,
      draftConfig.appearance.themeOverride,
      customThemes,
    );
    return resolveThemeTokens(
      { ...preset, baseMode: custom ? custom.baseMode : effectiveMode },
      custom?.accentColor ?? null,
      custom?.tokenOverrides ?? {},
      {
        reduceTransparency:
          draftConfig.behavior.reducedTransparency || appReduceTransparency,
      },
    );
  }, [
    draftConfig.appearance.themeOverride,
    draftConfig.behavior.reducedTransparency,
    appThemeMode,
    appReduceTransparency,
    customThemes,
  ]);

  useEffect(() => {
    if (!fullscreenOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setFullscreenOpen(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenOpen]);

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {/* Live preview card */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-pill bg-ready" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-text-primary">Live preview</h3>
          </div>

          <div className="flex items-center gap-1.5">
            <div
              role="group"
              aria-label="Live preview mode"
              className="inline-flex items-center rounded-md border border-border-subtle bg-bg p-0.5"
            >
              <button
                type="button"
                aria-pressed={previewMode === 'compact'}
                onClick={() => setPreviewMode('compact')}
                className={cn(
                  'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  previewMode === 'compact'
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                Compact
              </button>
              <button
                type="button"
                aria-pressed={previewMode === 'expanded'}
                onClick={() => setPreviewMode('expanded')}
                className={cn(
                  'rounded-sm px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus-ring',
                  previewMode === 'expanded'
                    ? 'bg-accent-soft text-accent'
                    : 'text-text-secondary hover:text-text-primary',
                )}
              >
                Expanded
              </button>
            </div>

            <button
              type="button"
              onClick={() => setFullscreenOpen(true)}
              aria-label="Open full-size Orbit Bar preview"
              title="Expand preview"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-bg text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
            >
              <Maximize2 size={13} strokeWidth={1.9} aria-hidden="true" />
            </button>
          </div>
        </div>

        <PreviewDesktopCanvas
          config={draftConfig}
          previewMode={previewMode}
          overrideThemeTokens={overrideThemeTokens}
          appReduceTransparency={appReduceTransparency}
          compactStage
        />

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-muted">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <Moon size={12} strokeWidth={1.85} aria-hidden="true" />
              <span>{themeDisplayName}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin size={12} strokeWidth={1.85} aria-hidden="true" />
              <span>{ANCHOR_LABELS[draftConfig.position.anchor]}</span>
            </span>
          </div>
          <span>Preview data</span>
        </div>
      </section>

      {/* Bar presets */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4">
        <div className="mb-3 flex items-center gap-2">
          <Layers size={15} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-text-primary">Bar presets</h3>
        </div>

        <div
          role="radiogroup"
          aria-label="Orbit Bar presets"
          className="grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {ORBIT_BAR_PRESETS.map((preset) => {
            const Icon = PRESET_ICONS[preset.id];
            const isSelected = draftConfig.activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onSelectPreset(preset.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-[11px] font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  isSelected
                    ? 'border-accent bg-accent-soft text-text-primary'
                    : 'border-border-subtle bg-bg text-text-secondary hover:border-border-strong hover:text-text-primary',
                )}
              >
                <Icon
                  size={15}
                  strokeWidth={1.85}
                  className={isSelected ? 'text-accent' : 'text-text-muted'}
                  aria-hidden="true"
                />
                <span className="truncate">{preset.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Action bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface px-4 py-3">
        <span
          role="status"
          className={cn(
            'inline-flex items-center gap-1.5 text-xs font-medium',
            isDirty ? 'text-warning' : 'text-ready',
          )}
        >
          <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
          <span>{isDirty ? 'Unsaved changes' : 'All changes saved'}</span>
        </span>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={onReset}
            disabled={!isDirty || saving}
            className="h-8 px-3"
          >
            <RotateCcw size={13} strokeWidth={2} aria-hidden="true" />
            <span>Reset</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onApply}
            disabled={saving || (!isDirty && !justApplied)}
            className="h-8 px-3.5"
          >
            <Check size={14} strokeWidth={2.4} aria-hidden="true" />
            <span>{saving ? 'Applying...' : justApplied ? 'Applied' : 'Apply changes'}</span>
          </Button>
        </div>
      </div>

      {/* Fullscreen preview dialog */}
      {fullscreenOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Orbit Bar preview"
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/90 p-6"
          onClick={() => setFullscreenOpen(false)}
        >
          <div
            className="flex w-full max-w-[780px] flex-col gap-3 rounded-xl border border-border-strong bg-surface p-4 shadow-elevated"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-pill bg-ready" aria-hidden="true" />
                <h4 className="text-sm font-semibold text-text-primary">
                  Orbit Bar Live Preview
                </h4>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                iconOnly
                onClick={() => setFullscreenOpen(false)}
                aria-label="Close full-size preview"
              >
                <X size={15} strokeWidth={2} aria-hidden="true" />
              </Button>
            </div>
            <PreviewDesktopCanvas
              config={draftConfig}
              previewMode={previewMode}
              overrideThemeTokens={overrideThemeTokens}
              appReduceTransparency={appReduceTransparency}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
