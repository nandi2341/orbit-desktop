import type { ReactNode } from 'react';
import { MountainBackdrop } from './MountainBackdrop.tsx';

export interface AppShellProps {
  sidebar: ReactNode;
  header: ReactNode;
  playerBar?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function AppShell({ sidebar, header, playerBar, footer, children }: AppShellProps) {
  return (
    <div className="relative flex h-full w-full overflow-hidden bg-bg text-text-primary">
      <MountainBackdrop />
      <div className="relative z-10 flex h-full shrink-0">{sidebar}</div>
      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {header}
        <main className="flex min-h-0 flex-1 flex-col items-center overflow-x-hidden overflow-y-auto px-5 py-4">
          {children}
        </main>
        {playerBar}
        {footer ? (
          <footer className="flex h-[var(--shell-footer-height)] shrink-0 items-center justify-between gap-4 border-t border-border-subtle bg-surface px-5 text-xs text-text-muted">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}
