import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

export interface PointerDragState {
  itemId: string;
  sourceIndex: number;
}

/**
 * Reusable single-list Pointer Events drag-and-drop reorder hook (WebView2-safe).
 * Avoids HTML5 DnD conflicts with Tauri 2 native `dragDropEnabled`.
 */
export function usePointerReorder(onMove: (itemId: string, sourceIndex: number, targetIndex: number) => void) {
  const [dragState, setDragState] = useState<PointerDragState | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<PointerDragState | null>(null);
  const dropRef = useRef<number | null>(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;

  useEffect(() => {
    function clearVisuals() {
      dragRef.current = null;
      dropRef.current = null;
      setDragState(null);
      setDropIndex(null);
      if (typeof document !== 'undefined') {
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
      }
    }

    function hitTest(clientX: number, clientY: number): number | null {
      const root = containerRef.current;
      if (!root) return null;
      const rows = root.querySelectorAll<HTMLElement>('[data-reorder-index]');
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (
          clientX >= rect.left &&
          clientX <= rect.right &&
          clientY >= rect.top &&
          clientY <= rect.bottom
        ) {
          const idx = Number(row.dataset.reorderIndex);
          return clientY > rect.top + rect.height / 2 ? idx + 1 : idx;
        }
      }
      const rootRect = root.getBoundingClientRect();
      if (clientX >= rootRect.left && clientX <= rootRect.right) {
        if (clientY >= rootRect.top - 12 && clientY < rootRect.top) return 0;
        if (clientY > rootRect.bottom && clientY <= rootRect.bottom + 12) return rows.length;
        if (clientY >= rootRect.top && clientY <= rootRect.bottom) return dropRef.current;
      }
      return null;
    }

    function handleMove(event: PointerEvent) {
      if (!dragRef.current) return;
      const next = hitTest(event.clientX, event.clientY);
      if (next !== dropRef.current) {
        dropRef.current = next;
        setDropIndex(next);
      }
    }

    function handleUp() {
      const active = dragRef.current;
      const rawTarget = dropRef.current;
      if (!active) return;
      clearVisuals();
      if (rawTarget === null) return;
      const adjusted = rawTarget > active.sourceIndex ? rawTarget - 1 : rawTarget;
      if (adjusted === active.sourceIndex) return;
      onMoveRef.current(active.itemId, active.sourceIndex, adjusted);
    }

    function handleCancel() {
      if (!dragRef.current) return;
      clearVisuals();
    }

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleCancel);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleCancel);
      clearVisuals();
    };
  }, []);

  function startDrag(event: ReactPointerEvent<HTMLElement>, itemId: string, sourceIndex: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const state = { itemId, sourceIndex };
    dragRef.current = state;
    dropRef.current = sourceIndex;
    setDragState(state);
    setDropIndex(sourceIndex);
    if (typeof document !== 'undefined') {
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
    }
  }

  return { containerRef, dragState, dropIndex, startDrag };
}
