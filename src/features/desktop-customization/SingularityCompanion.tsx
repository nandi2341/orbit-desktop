import { useEffect, useRef, useState } from 'react';
import { useDesktopCustomizationStore } from '../../stores/desktopCustomizationStore.ts';
import { useFocusStore } from '../../stores/focusStore.ts';
import { useNotificationsStore } from '../../stores/notificationsStore.ts';
import { usePlaybackStore } from '../../stores/playbackStore.ts';
import type { SingularityActivityState } from '../../types/desktopCustomization.ts';
import { SingularityCanvas } from './SingularityCanvas.tsx';

function getGridPositionStyle(gridIndex: number): React.CSSProperties {
  const safe = Math.max(0, Math.min(8, Math.round(gridIndex)));
  const row = Math.floor(safe / 3);
  const col = safe % 3;

  const style: React.CSSProperties = {
    position: 'fixed',
  };

  if (row === 0) {
    style.top = '72px';
  } else if (row === 1) {
    style.top = '50%';
  } else {
    style.bottom = '52px';
  }

  if (col === 0) {
    style.left = '248px';
  } else if (col === 1) {
    style.left = '50%';
  } else {
    style.right = '24px';
  }

  if (row === 1 && col === 1) {
    style.transform = 'translate(-50%, -50%)';
  } else if (row === 1) {
    style.transform = 'translateY(-50%)';
  } else if (col === 1) {
    style.transform = 'translateX(-50%)';
  }

  return style;
}

/**
 * Floating in-app ORBIT Singularity companion rendered inside the main workspace
 * when `showCompanion` is enabled. Uses Pointer Events for dragging and halts
 * animation completely when `pauseAnimation` is enabled.
 */
export function SingularityCompanion() {
  const config = useDesktopCustomizationStore((s) => s.singularity);
  const focusTimerState = useFocusStore((s) => s.timerState);
  const audioState = usePlaybackStore((s) => s.audio.state);
  const unreadCount = useNotificationsStore((s) => s.unreadCount);

  const [dragOffset, setDragOffset] = useState<{ x: number; y: number } | null>(null);
  const dragOriginRef = useRef<{
    pointerX: number;
    pointerY: number;
    originX: number;
    originY: number;
  } | null>(null);

  // Reset custom drag offset whenever the user picks a new 3x3 anchor position.
  useEffect(() => {
    setDragOffset(null);
  }, [config.desktopPosition]);

  if (!config.showCompanion) {
    return null;
  }

  let liveActivity: SingularityActivityState = 'idle';
  if (config.activityAwareness) {
    if (focusTimerState === 'running') {
      liveActivity = 'focus-active';
    } else if (audioState === 'playing') {
      liveActivity = 'music-playing';
    } else if (unreadCount > 0) {
      liveActivity = 'notification-available';
    }
  }

  const companionSize = Math.max(80, Math.min(220, Math.round(config.size * 0.72)));
  const positionStyle: React.CSSProperties = dragOffset
    ? {
        position: 'fixed',
        left: `${dragOffset.x}px`,
        top: `${dragOffset.y}px`,
      }
    : getGridPositionStyle(config.desktopPosition);

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!config.dragToMove) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragOriginRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      originX: rect.left,
      originY: rect.top,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const origin = dragOriginRef.current;
    if (!origin || !config.dragToMove) return;
    const dx = event.clientX - origin.pointerX;
    const dy = event.clientY - origin.pointerY;
    const maxX = Math.max(0, window.innerWidth - companionSize);
    const maxY = Math.max(0, window.innerHeight - companionSize);
    setDragOffset({
      x: Math.max(0, Math.min(maxX, origin.originX + dx)),
      y: Math.max(0, Math.min(maxY, origin.originY + dy)),
    });
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragOriginRef.current) return;
    dragOriginRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div
      data-testid="singularity-companion"
      data-grid-position={config.desktopPosition}
      data-activity-state={liveActivity}
      style={positionStyle}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`z-[var(--z-overlay)] select-none ${
        config.dragToMove ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
      }`}
      title={
        config.dragToMove
          ? 'ORBIT Singularity companion (drag to move)'
          : 'ORBIT Singularity companion'
      }
    >
      <SingularityCanvas
        config={config}
        activityState={liveActivity}
        width={companionSize}
        height={companionSize}
        interactive={config.enableInteraction}
      />
    </div>
  );
}
