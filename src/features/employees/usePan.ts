import { useEffect, useRef } from 'react';

const DRAG_FROM = 5;

export function usePan<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    let start: { x: number; y: number; left: number; top: number } | null = null;
    let dragged = false;

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      start = { x: e.clientX, y: e.clientY, left: area.scrollLeft, top: area.scrollTop };
      dragged = false;
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!dragged) {
        if (Math.hypot(dx, dy) < DRAG_FROM) return;
        dragged = true;
        area.setPointerCapture(e.pointerId);
        area.dataset.panning = '';
      }
      area.scrollLeft = start.left - dx;
      area.scrollTop = start.top - dy;
    };
    const up = (e: PointerEvent) => {
      if (!start) return;
      start = null;
      if (area.hasPointerCapture(e.pointerId)) area.releasePointerCapture(e.pointerId);
      delete area.dataset.panning;
    };
    const select = (e: Event) => { if (start) e.preventDefault(); };
    const click = (e: MouseEvent) => {
      if (!dragged) return;
      dragged = false;
      e.preventDefault();
      e.stopPropagation();
    };

    area.addEventListener('pointerdown', down);
    area.addEventListener('pointermove', move);
    area.addEventListener('pointerup', up);
    area.addEventListener('pointercancel', up);
    area.addEventListener('click', click, true);
    area.addEventListener('selectstart', select);
    return () => {
      area.removeEventListener('selectstart', select);
      area.removeEventListener('pointerdown', down);
      area.removeEventListener('pointermove', move);
      area.removeEventListener('pointerup', up);
      area.removeEventListener('pointercancel', up);
      area.removeEventListener('click', click, true);
    };
  }, []);

  return ref;
}
