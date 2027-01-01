import { Database, Keyboard, ShieldCheck } from 'lucide-react';
import { OrbitLogoMark } from '../../components/ui/OrbitLogoMark.tsx';

const KEYBOARD_SHORTCUTS: readonly { keys: string; description: string }[] = [
  { keys: 'Ctrl + K', description: 'Toggle Orbit Bar compact/expanded panel' },
  { keys: 'Esc', description: 'Close active overlay, menu, or Orbit Bar panel' },
  { keys: 'Space', description: 'Play or pause active music track' },
  { keys: 'Ctrl + Left / Right', description: 'Previous or next track' },
  { keys: 'Shift + Left / Right', description: 'Seek backward or forward 5 seconds' },
  { keys: 'Ctrl + Up / Down', description: 'Adjust playback volume by 5%' },
  { keys: 'M / S / R', description: 'Toggle mute, shuffle, or repeat mode' },
  { keys: 'L / Q', description: 'Toggle Lyrics or Queue view inside Music' },
];

const TECH_STACK: readonly { label: string; value: string }[] = [
  { label: 'Desktop shell', value: 'Tauri 2 + Rust' },
  { label: 'Frontend', value: 'React 19 + TypeScript + Vite' },
  { label: 'Styling & state', value: 'Tailwind CSS v4 + Zustand' },
  { label: 'Persistence', value: 'SQLite v14 (rusqlite, bundled)' },
];

export function AboutOrbitTab() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      {/* Brand identity card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border-subtle bg-surface p-6">
        <div className="flex items-center gap-4">
          <span className="inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-accent-border bg-accent-soft text-text-primary">
            <OrbitLogoMark size={36} />
          </span>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xl font-bold tracking-[-0.02em] text-text-primary">
                ORBIT
              </h3>
              <span className="rounded-sm border border-border bg-bg px-2 py-0.5 text-[11px] font-medium text-text-secondary tabular-nums">
                v0.1.0
              </span>
            </div>
            <p className="text-sm text-text-secondary">
              Everything you need, within your orbit.
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-md border border-ready-border bg-ready-soft px-3 py-1.5 text-xs font-medium text-ready">
          <ShieldCheck size={14} strokeWidth={2} aria-hidden="true" />
          Local-first · Zero telemetry
        </span>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Stack & privacy summary */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <div className="flex items-center gap-2.5">
            <Database size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-text-primary">Architecture &amp; Storage</h4>
          </div>

          <dl className="divide-y divide-border-subtle">
            {TECH_STACK.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-4 py-2.5 text-xs">
                <dt className="text-text-muted">{row.label}</dt>
                <dd className="text-right font-medium text-text-primary">{row.value}</dd>
              </div>
            ))}
          </dl>

          <p className="text-xs leading-relaxed text-text-secondary">
            ORBIT stores notes, tasks, calendar events, focus history, habits, music
            metadata, themes, Orbit Bar settings, and desktop customization strictly
            inside your local SQLite database. No usage analytics or telemetry are
            collected.
          </p>
        </section>

        {/* Keyboard shortcuts summary */}
        <section className="flex flex-col gap-4 rounded-xl border border-border-subtle bg-surface p-5">
          <div className="flex items-center gap-2.5">
            <Keyboard size={16} strokeWidth={1.85} className="text-accent" aria-hidden="true" />
            <h4 className="text-sm font-semibold text-text-primary">Keyboard Shortcuts</h4>
          </div>

          <ul className="divide-y divide-border-subtle">
            {KEYBOARD_SHORTCUTS.map((sc) => (
              <li
                key={sc.keys}
                className="flex items-center justify-between gap-3 py-2 text-xs"
              >
                <span className="text-text-secondary">{sc.description}</span>
                <kbd className="shrink-0 rounded-sm border border-border bg-bg px-2 py-0.5 font-sans text-[11px] font-medium text-text-primary">
                  {sc.keys}
                </kbd>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
