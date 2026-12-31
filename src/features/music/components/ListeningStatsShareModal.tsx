import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, X } from 'lucide-react';
import { Button } from '../../../components/ui/index.ts';
import type { ListeningStatsReport } from '../../../types/index.ts';
import { cn } from '../../../utils/cn.ts';
import {
  buildShareFilename,
  loadLocalArtworkImages,
  readShareThemePalette,
  renderListeningStatsShareCard,
  SHARE_CARD_DIMENSIONS,
  type ShareCardFormat,
} from '../listeningStatsHelpers.ts';

export interface ListeningStatsShareModalProps {
  open: boolean;
  report: ListeningStatsReport;
  onClose: () => void;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not encode PNG image from canvas.'));
          return;
        }
        resolve(blob);
      },
      'image/png',
      1,
    );
  });
}

export function ListeningStatsShareModal({
  open,
  report,
  onClose,
}: ListeningStatsShareModalProps) {
  const [format, setFormat] = useState<ShareCardFormat>('story');
  const [rendering, setRendering] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const focusTimer = window.setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 0);

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatusMessage(null);
    setCopied(false);

    async function draw() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      setRendering(true);
      try {
        const keys = [
          report.topArtists[0]?.artworkCacheKey,
          ...report.topSongs.slice(0, 5).map((s) => s.artworkCacheKey),
        ];
        const images = await loadLocalArtworkImages(keys);
        if (cancelled) return;
        const palette = readShareThemePalette();
        renderListeningStatsShareCard(canvas, report, format, palette, images);
      } catch (err) {
        if (!cancelled) {
          setStatusMessage({
            tone: 'error',
            text: err instanceof Error ? err.message : 'Failed to render share card.',
          });
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    }

    void draw();
    return () => {
      cancelled = true;
    };
  }, [open, report, format]);

  if (!open) return null;

  const dims = SHARE_CARD_DIMENSIONS[format];

  async function handleCopyImage() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setStatusMessage(null);
    try {
      const blob = await canvasToBlob(canvas);
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.write !== 'function' ||
        typeof ClipboardItem === 'undefined'
      ) {
        setStatusMessage({
          tone: 'error',
          text: 'Clipboard image copy is not supported here. Use Save PNG instead.',
        });
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopied(true);
      setStatusMessage({ tone: 'ok', text: 'PNG image copied to clipboard.' });
    } catch {
      setStatusMessage({
        tone: 'error',
        text: 'Could not copy image to clipboard. Try Save PNG instead.',
      });
    }
  }

  async function handleSavePng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setStatusMessage(null);
    try {
      const blob = await canvasToBlob(canvas);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = buildShareFilename(report.summary.range, report.summary.sourceFilter);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatusMessage({
        tone: 'ok',
        text: `Saved ${buildShareFilename(report.summary.range, report.summary.sourceFilter)}.`,
      });
    } catch {
      setStatusMessage({
        tone: 'error',
        text: 'Could not generate PNG download from canvas.',
      });
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg/80 p-4"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="listening-stats-share-title"
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border-strong bg-surface shadow-elevated"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
          <div>
            <h2
              id="listening-stats-share-title"
              className="m-0 text-base font-semibold text-text-primary"
            >
              Share Listening Stats
            </h2>
            <p className="mt-0.5 mb-0 text-xs text-text-muted">
              Rendered offline using your active ORBIT theme and local artwork.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            aria-label="Close share dialog"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-secondary transition-colors duration-[var(--duration-fast)] hover:bg-surface-hover hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
          >
            <X size={16} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Share card format"
              className="inline-flex rounded-lg border border-border-subtle bg-bg p-1"
            >
              <button
                type="button"
                aria-pressed={format === 'story'}
                onClick={() => setFormat('story')}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  format === 'story'
                    ? 'bg-accent text-text-on-accent'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                Story (9:16)
              </button>
              <button
                type="button"
                aria-pressed={format === 'square'}
                onClick={() => setFormat('square')}
                className={cn(
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors duration-[var(--duration-fast)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring',
                  format === 'square'
                    ? 'bg-accent text-text-on-accent'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                )}
              >
                Square (1:1)
              </button>
            </div>

            <span className="text-xs text-text-muted tabular-nums">
              {dims.width} x {dims.height} PNG
            </span>
          </div>

          <div className="flex min-h-[260px] items-center justify-center rounded-lg border border-border-subtle bg-bg p-4">
            <canvas
              ref={canvasRef}
              width={dims.width}
              height={dims.height}
              aria-label={`Listening stats share card preview (${dims.width} by ${dims.height})`}
              className={cn(
                'block rounded-lg border border-border-subtle shadow-card',
                format === 'story'
                  ? 'max-h-[46vh] w-auto aspect-[9/16]'
                  : 'max-h-[46vh] w-auto aspect-square',
                rendering && 'opacity-70',
              )}
            />
          </div>

          {statusMessage ? (
            <p
              role="status"
              className={cn(
                'm-0 rounded-md border px-3 py-2 text-xs',
                statusMessage.tone === 'ok'
                  ? 'border-ready-border bg-ready-soft text-ready'
                  : 'border-danger-border bg-danger-soft text-danger',
              )}
            >
              {statusMessage.text}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border-subtle px-5 py-3.5">
          <Button variant="secondary" size="sm" onClick={() => void handleCopyImage()}>
            {copied ? (
              <Check size={14} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Copy size={14} strokeWidth={2} aria-hidden="true" />
            )}
            <span>{copied ? 'Copied' : 'Copy Image'}</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => void handleSavePng()}>
            <Download size={14} strokeWidth={2} aria-hidden="true" />
            <span>Save PNG</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
