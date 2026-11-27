import { useEffect, useRef, useState, type PointerEvent, type RefObject } from 'react';

type Drag = { id: string; x: number; y: number; startX: number; startY: number; width: number; moved: boolean };
export type DropSlot = { id: string; after: boolean };
export function useTaskDrag(enabled: boolean, scroll: RefObject<HTMLDivElement | null>, onDrop: (id: string, slot: DropSlot) => void) {
  const pending = useRef<Drag | null>(null); const [drag, setDrag] = useState<Drag | null>(null);
  const [slot, setSlot] = useState<DropSlot | null>(null); const currentSlot = useRef<DropSlot | null>(null);
  const callback = useRef(onDrop);
  useEffect(() => { callback.current = onDrop; }, [onDrop]);
  useEffect(() => {
    if (!enabled) return;
    const update = () => {
      const value = pending.current; if (!value?.moved) return;
      const bounds = scroll.current?.getBoundingClientRect();
      const inside = bounds && value.x >= bounds.left && value.x <= bounds.right && value.y >= bounds.top - 12 && value.y <= bounds.bottom + 12;
      const cards = inside ? [...scroll.current!.querySelectorAll<HTMLElement>('[data-task-id]')]
        .filter((element) => element.dataset.taskId !== value.id && element.querySelector('.tl-handle')) : [];
      const target = cards.find((element) => value.y < element.getBoundingClientRect().bottom) ?? cards.at(-1);
      const rect = target?.getBoundingClientRect();
      const next = target && rect ? { id: target.dataset.taskId!, after: value.y > rect.top + rect.height / 2 } : null;
      currentSlot.current = next;
      setSlot((old) => old?.id === next?.id && old?.after === next?.after ? old : next);
      setDrag({ ...value });
    };
    const move = (event: globalThis.PointerEvent) => {
      const value = pending.current; if (!value) return;
      value.x = event.clientX; value.y = event.clientY;
      if (Math.hypot(value.x - value.startX, value.y - value.startY) > 5) value.moved = true;
      if (value.moved) { event.preventDefault(); update(); }
    };
    const clear = () => { pending.current = null; currentSlot.current = null; setDrag(null); setSlot(null); };
    const up = () => {
      const value = pending.current; const target = currentSlot.current;
      clear(); if (value?.moved && target) callback.current(value.id, target);
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') clear(); };
    let frame = 0;
    const tick = () => {
      const value = pending.current; const element = scroll.current;
      if (value?.moved && element) {
        const rect = element.getBoundingClientRect();
        if (value.x >= rect.left && value.x <= rect.right && value.y >= rect.top - 24 && value.y <= rect.bottom + 24) {
          const speed = value.y < rect.top + 48 ? -10 : value.y > rect.bottom - 48 ? 10 : 0;
          if (speed) { element.scrollTop += speed; update(); }
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    document.addEventListener('pointermove', move, { passive: false }); document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', clear); document.addEventListener('lostpointercapture', clear);
    document.addEventListener('keydown', key); window.addEventListener('blur', clear);
    return () => {
      pending.current = null; currentSlot.current = null; setDrag(null); setSlot(null); cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', clear); document.removeEventListener('lostpointercapture', clear);
      document.removeEventListener('keydown', key); window.removeEventListener('blur', clear);
    };
  }, [enabled, scroll]);
  const start = (id: string, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); const rect = event.currentTarget.closest('article')!.getBoundingClientRect();
    pending.current = { id, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY, width: rect.width, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  return { drag: enabled ? drag : null, slot: enabled ? slot : null, start };
}
