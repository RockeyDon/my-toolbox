import { useEffect, useRef } from 'react';

export function useMenuDismiss<T extends HTMLElement = HTMLElement>(open: boolean, close: () => void) {
  const root = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const pointer = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!root.current?.contains(target) || !target.closest('.tl-task-actions,.tl-line-actions,.ui-icon-button')) close();
    };
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.stopPropagation(); close(); } };
    document.addEventListener('pointerdown', pointer); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', pointer); document.removeEventListener('keydown', key); };
  }, [open, close]);
  return root;
}
