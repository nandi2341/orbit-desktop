import { Bell, Calendar, Search, User } from 'lucide-react';
import { Badge, Button } from '../../../components/ui/index.ts';
import { formatDashboardDate, getGreetingForHour } from '../dashboardPreviewData.ts';

export function DashboardHeader() {
  const now = new Date();
  const greeting = getGreetingForHour(now.getHours());
  const dateLabel = formatDashboardDate(now);

  return (
    <section
      aria-label="Dashboard overview header"
      className="relative overflow-hidden rounded-lg border border-border-subtle bg-surface px-5 py-4 shadow-card"
    >
      {/* Subtle atmospheric horizon tint using semantic tokens only (no external images, no blur). */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(120% 140% at 82% -10%, var(--color-accent-secondary-soft) 0%, transparent 56%), radial-gradient(90% 120% at 15% 120%, var(--color-accent-soft) 0%, transparent 62%)',
        }}
      />

      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-[24px] leading-tight font-bold tracking-[-0.025em] text-text-primary">
              {greeting}
            </h2>
            <Badge tone="neutral" className="text-[11px]">
              Sample preview
            </Badge>
          </div>
          <p className="mt-1 text-sm text-text-secondary">
            Here&apos;s your productivity overview.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-bg/60 px-3 py-1.5 text-xs font-medium text-text-secondary">
            <Calendar size={14} strokeWidth={1.8} className="shrink-0 text-accent" aria-hidden="true" />
            <span className="whitespace-nowrap">{dateLabel}</span>
          </div>

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Quick search (available in Orbit Bar phase)"
            title="Search — placeholder (Phase 2.2 Orbit Bar)"
          >
            <Search size={15} strokeWidth={1.8} aria-hidden="true" />
          </Button>

          <Button
            variant="ghost"
            size="sm"
            iconOnly
            disabled
            aria-label="Notifications (planned)"
            title="Notifications — placeholder"
          >
            <Bell size={15} strokeWidth={1.8} aria-hidden="true" />
          </Button>

          <span
            title="Local profile placeholder"
            aria-label="Local profile placeholder"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-pill border border-accent-border bg-accent-soft text-accent-secondary"
          >
            <User size={15} strokeWidth={1.9} aria-hidden="true" />
          </span>
        </div>
      </div>
    </section>
  );
}
