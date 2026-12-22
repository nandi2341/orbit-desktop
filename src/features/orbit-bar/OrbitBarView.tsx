import { useState } from 'react';
import { Command, Keyboard, Layers } from 'lucide-react';
import { Badge, Card } from '../../components/ui/index.ts';
import { useAppStore } from '../../stores/appStore.ts';
import { OrbitBarCompact } from './components/OrbitBarCompact.tsx';
import { OrbitBarExpanded } from './components/OrbitBarExpanded.tsx';
import {
  clampVolumePercent,
  ORBIT_BAR_DEFAULT_PRESET,
  ORBIT_BAR_DEFAULT_VOLUME,
  type OrbitBarFocusPreset,
} from './orbitBarHelpers.ts';

/**
 * Dedicated preview workspace for the existing `#/orbit-bar` route.
 * Displays both Compact and Expanded states inline inside the single main window
 * alongside honest notes on shortcuts, scope, and preview-only controls.
 */
export function OrbitBarView() {
  const navigate = useAppStore((state) => state.navigate);
  const toggleOrbitBar = useAppStore((state) => state.toggleOrbitBar);
  const setOrbitBarExpanded = useAppStore((state) => state.setOrbitBarExpanded);
  const orbitBarExpanded = useAppStore((state) => state.orbitBarExpanded);

  const [focusPreset, setFocusPreset] = useState<OrbitBarFocusPreset>(ORBIT_BAR_DEFAULT_PRESET);
  const [focusPreviewRunning, setFocusPreviewRunning] = useState(false);
  const [musicPreviewPlaying, setMusicPreviewPlaying] = useState(false);
  const [volumePercent, setVolumePercent] = useState(ORBIT_BAR_DEFAULT_VOLUME);
  const [muted, setMuted] = useState(false);
  const [previewDate] = useState<Date>(() => new Date());

  function handleChangeVolume(nextVolume: number) {
    const clamped = clampVolumePercent(nextVolume);
    setVolumePercent(clamped);
    if (muted && clamped > 0) {
      setMuted(false);
    }
  }

  return (
    <div className="flex w-full max-w-[var(--shell-max-width)] min-w-0 flex-col gap-4">
      <Card variant="default" padding="md" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-accent-secondary">
            <Command size={19} strokeWidth={1.85} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-text-primary">
              Orbit Bar
            </h2>
            <p className="text-xs text-text-secondary">
              In-app quick control pill inside ORBIT&apos;s single main window (no separate native window).
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Badge tone="secondary">Phase 2.2 Preview</Badge>
          <Badge tone="neutral">Ctrl+K / Esc</Badge>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card variant="default" padding="md" className="flex min-w-0 flex-col gap-4 lg:col-span-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-text-primary">
            <Layers size={15} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
            <span>Compact State</span>
          </div>

          <div className="flex items-center justify-center rounded-lg border border-border-subtle bg-bg py-8">
            <OrbitBarCompact
              expanded={orbitBarExpanded}
              focusPreset={focusPreset}
              focusPreviewRunning={focusPreviewRunning}
              onToggle={toggleOrbitBar}
            />
          </div>

          <p className="text-xs leading-relaxed text-text-secondary">
            Klik pill di atas (atau pada bagian tengah TopBar di route mana pun) untuk membuka/menutup panel Expanded in-app.
          </p>

          <div className="flex items-start gap-2 rounded-md border border-border-subtle bg-bg/60 p-3 text-xs text-text-secondary">
            <Keyboard size={14} strokeWidth={1.85} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
            <span>
              Shortcut internal: <strong className="text-text-primary">Ctrl+K</strong> untuk toggle,{' '}
              <strong className="text-text-primary">Esc</strong> untuk menutup. Tidak mengganggu input teks; global OS hotkey dijadwalkan di Phase 7.
            </span>
          </div>
        </Card>

        <Card variant="default" padding="md" className="flex min-w-0 flex-col items-center gap-4 lg:col-span-7">
          <div className="flex w-full items-center justify-between gap-2">
            <span className="text-sm font-semibold text-text-primary">Expanded State</span>
            <span className="text-[11px] text-text-muted">Static/local UI preview</span>
          </div>

          <div className="flex w-full items-center justify-center rounded-lg border border-border-subtle bg-bg p-4">
            <OrbitBarExpanded
              now={previewDate}
              focusPreset={focusPreset}
              focusPreviewRunning={focusPreviewRunning}
              musicPreviewPlaying={musicPreviewPlaying}
              volumePercent={volumePercent}
              muted={muted}
              onSelectPreset={setFocusPreset}
              onToggleFocusPreview={() => setFocusPreviewRunning((prev) => !prev)}
              onResetFocusPreview={() => {
                setFocusPreviewRunning(false);
                setFocusPreset(ORBIT_BAR_DEFAULT_PRESET);
              }}
              onToggleMusicPreview={() => setMusicPreviewPlaying((prev) => !prev)}
              onChangeVolume={handleChangeVolume}
              onToggleMute={() => setMuted((prev) => !prev)}
              onNavigate={navigate}
              onCollapse={() => setOrbitBarExpanded(false)}
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
