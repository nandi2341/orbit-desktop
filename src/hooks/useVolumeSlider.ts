import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlaybackStore } from '../stores/playbackStore.ts';

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Smooth optimistic volume slider hook shared by PersistentPlayerBar and OrbitBar.
 * Updates local thumb/fill/% immediately, sends throttled live CPAL audio updates
 * while dragging (without writing SQLite), and persists once on pointer release/blur.
 */
export function useVolumeSlider() {
  const storeVolume = usePlaybackStore((s) => s.audio.volume);
  const muted = usePlaybackStore((s) => s.audio.muted);
  const setVolumeDragging = usePlaybackStore((s) => s.setVolumeDragging);
  const setVolumeLive = usePlaybackStore((s) => s.setVolumeLive);
  const commitVolume = usePlaybackStore((s) => s.commitVolume);

  const [draftVolume, setDraftVolume] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const isDraggingRef = useRef(false);
  const latestDraftRef = useRef<number | null>(null);

  const finishDrag = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    const finalPercent = latestDraftRef.current;
    latestDraftRef.current = null;
    setIsDragging(false);
    setDraftVolume(null);
    void commitVolume(finalPercent ?? undefined);
  }, [commitVolume]);

  useEffect(() => {
    if (!isDragging || typeof window === 'undefined') return;
    const onGlobalRelease = () => finishDrag();
    window.addEventListener('pointerup', onGlobalRelease);
    window.addEventListener('pointercancel', onGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease);
      window.removeEventListener('pointercancel', onGlobalRelease);
    };
  }, [isDragging, finishDrag]);

  useEffect(() => {
    return () => {
      if (isDraggingRef.current) {
        finishDrag();
      }
    };
  }, [finishDrag]);

  const handlePointerDown = useCallback(() => {
    isDraggingRef.current = true;
    setIsDragging(true);
    setVolumeDragging(true);
  }, [setVolumeDragging]);

  const handleChange = useCallback(
    (rawValue: number) => {
      const clamped = clampPercent(rawValue);
      if (isDraggingRef.current) {
        latestDraftRef.current = clamped;
        setDraftVolume(clamped);
        setVolumeLive(clamped);
      } else {
        setVolumeLive(clamped);
        void commitVolume(clamped);
      }
    },
    [setVolumeLive, commitVolume],
  );

  const handleKeyUp = useCallback(() => {
    if (isDraggingRef.current) {
      finishDrag();
    }
  }, [finishDrag]);

  const handleBlur = useCallback(() => {
    if (isDraggingRef.current) {
      finishDrag();
    }
  }, [finishDrag]);

  const displayPercent =
    isDragging && draftVolume !== null
      ? draftVolume
      : muted
        ? 0
        : clampPercent(storeVolume * 100);

  return {
    displayPercent,
    muted,
    isDragging,
    handlePointerDown,
    handleChange,
    handlePointerUp: finishDrag,
    handlePointerCancel: finishDrag,
    handleKeyUp,
    handleBlur,
  };
}
