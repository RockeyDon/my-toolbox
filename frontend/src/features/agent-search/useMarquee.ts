import { useEffect, useRef, useState } from 'react';
import type { PointerEvent, RefObject } from 'react';

type Box = { left: number; top: number; width: number; height: number };
export function useMarquee(chat: RefObject<HTMLDivElement | null>, enabled: boolean, onSelect: (ids: Set<string>) => void, onClear: () => void) {
  const [box, setBox] = useState<Box | null>(null);
  const drag = useRef<{ x: number; y: number; clientX: number; clientY: number; moved: boolean; pointer: number } | null>(null);
  const suppressClick = useRef(false);
  const callbacks = useRef({ onSelect, onClear });
  useEffect(() => { callbacks.current = { onSelect, onClear }; });
  useEffect(() => {
    const element = chat.current;
    if (!enabled || !element) return;
    let frame = 0;
    const draw = () => {
      const current = drag.current;
      if (!current) return;
      const bounds = element.getBoundingClientRect();
      const x = Math.max(0, Math.min(element.clientWidth, current.clientX - bounds.left));
      const y = Math.max(0, Math.min(element.clientHeight, current.clientY - bounds.top));
      const next = { left: Math.min(current.x, x), top: Math.min(current.y, y + element.scrollTop),
        width: Math.abs(current.x - x), height: Math.abs(current.y - y - element.scrollTop) };
      if (!current.moved && Math.hypot(next.width, next.height) < 6) return;
      current.moved = true;
      setBox(next);
      const ids = new Set<string>();
      element.querySelectorAll<HTMLElement>('[data-message-id]').forEach((message) => {
        const rect = message.getBoundingClientRect();
        const left = rect.left - bounds.left; const top = rect.top - bounds.top + element.scrollTop;
        if (left < next.left + next.width && left + rect.width > next.left && top < next.top + next.height && top + rect.height > next.top) {
          ids.add(message.dataset.messageId!);
        }
      });
      callbacks.current.onSelect(ids);
    };
    const scroll = () => {
      const current = drag.current;
      if (!current) return;
      const bounds = element.getBoundingClientRect();
      const distance = current.clientY - bounds.top;
      const delta = distance < 36 ? -Math.min(18, (36 - distance) / 3)
        : distance > element.clientHeight - 36 ? Math.min(18, (distance - element.clientHeight + 36) / 3) : 0;
      if (current.moved && delta) { element.scrollTop += delta; draw(); }
      frame = requestAnimationFrame(scroll);
    };
    const move = (event: globalThis.PointerEvent) => {
      if (!drag.current || event.pointerId !== drag.current.pointer) return;
      drag.current.clientX = event.clientX; drag.current.clientY = event.clientY; draw();
      if (drag.current.moved) event.preventDefault();
      if (!frame) frame = requestAnimationFrame(scroll);
    };
    const finish = (event: globalThis.PointerEvent) => {
      if (!drag.current || event.pointerId !== drag.current.pointer) return;
      suppressClick.current = drag.current.moved;
      if (!drag.current.moved) callbacks.current.onClear();
      drag.current = null; setBox(null); cancelAnimationFrame(frame); frame = 0;
    };
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { drag.current = null; setBox(null); cancelAnimationFrame(frame); frame = 0; }
    };
    window.addEventListener('pointermove', move, { passive: false }); window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish); window.addEventListener('keydown', cancel);
    return () => {
      drag.current = null; cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish); window.removeEventListener('keydown', cancel);
    };
  }, [chat, enabled]);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!enabled || event.button !== 0 || event.pointerType === 'touch'
      || (event.target as HTMLElement).closest('article,button,a,input,textarea,summary,nav')) return;
    const element = chat.current!; const bounds = element.getBoundingClientRect();
    suppressClick.current = false;
    drag.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top + element.scrollTop,
      clientX: event.clientX, clientY: event.clientY, moved: false, pointer: event.pointerId };
    event.preventDefault();
  };
  return { box, onPointerDown, onClickCapture: (event: React.MouseEvent) => {
    if (suppressClick.current) { event.stopPropagation(); event.preventDefault(); suppressClick.current = false; }
  } };
}
