import { AppWindow, Layers, Palette } from 'lucide-react';
import { useThemeStore } from '../../stores/themeStore.ts';
import type { OrbitModuleMeta } from '../../types/app.ts';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { Divider } from '../ui/Divider.tsx';
import { ROUTE_ICONS } from './routeIcons.tsx';

export interface ModulePlaceholderProps {
  module: OrbitModuleMeta;
}

/**
 * Minimal, honest placeholder view for planned client-side routes.
 * Confirms routing, theme tokens, UI primitives, and Motion transitions
 * without inventing unapproved module business interfaces.
 */
export function ModulePlaceholder({ module }: ModulePlaceholderProps) {
  const mode = useThemeStore((state) => state.mode);
  const toggleMode = useThemeStore((state) => state.toggleMode);
  const Icon = ROUTE_ICONS[module.id];

  return (
    <div className="flex w-full max-w-[var(--shell-max-width)] flex-col gap-5">
      <Card variant="default" padding="lg" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-accent-border bg-accent-soft text-accent-secondary">
              <Icon size={20} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold tracking-[0.06em] text-accent uppercase">
                Route · {module.path}
              </span>
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-text-primary">
                {module.name}
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={module.status === 'prototype' ? 'secondary' : 'neutral'}>
              {module.status === 'prototype' ? 'Approved Prototype' : 'Planned Module'}
            </Badge>
            <Badge tone="accent">{module.phase}</Badge>
          </div>
        </div>

        <p className="max-w-[66ch] text-sm leading-relaxed text-text-secondary">
          {module.description}
        </p>

        <Divider />

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-text-muted">
          <span>
            Status: placeholder only — business UI and data layer are not implemented yet.
          </span>
          {module.referenceNote ? (
            <span className="rounded-sm border border-border-subtle bg-bg px-2 py-0.5 font-mono text-[11px] text-text-secondary">
              Ref: {module.referenceNote}
            </span>
          ) : null}
        </div>
      </Card>

      <section
        aria-label="UI Foundation verification"
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
      >
        <Card variant="default" padding="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <Layers size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Styling & Tokens</span>
          </div>
          <div className="text-sm font-semibold text-text-primary">Tailwind v4 + CSS Vars</div>
          <p className="text-xs leading-normal text-text-muted">
            Utilities map inline to root custom properties — zero duplicate color palette.
          </p>
        </Card>

        <Card variant="default" padding="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <Palette size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Active Theme</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-text-primary capitalize">
              {mode} mode
            </span>
            <Button variant="ghost" size="sm" onClick={toggleMode}>
              Toggle
            </Button>
          </div>
          <p className="text-xs leading-normal text-text-muted">
            Dark default; provisional Light tokens wired via <code>data-theme</code>.
          </p>
        </Card>

        <Card variant="default" padding="md" className="flex flex-col gap-2">
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <AppWindow size={14} strokeWidth={1.8} aria-hidden="true" />
            <span>Desktop Runtime</span>
          </div>
          <div className="text-sm font-semibold text-text-primary">Single Main Window</div>
          <p className="text-xs leading-normal text-text-muted">
            SQLite backend and adapters implemented; UI wiring and live verification pending. Windows integration in Phase 11.
          </p>
        </Card>
      </section>
    </div>
  );
}
