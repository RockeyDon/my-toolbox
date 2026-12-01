import { useRef, type KeyboardEvent } from 'react';

export function useImeGuard() {
  const composing = useRef(false);
  const endedAt = useRef(-Infinity);
  return {
    onCompositionStart: () => { composing.current = true; },
    onCompositionEnd: () => { composing.current = false; endedAt.current = performance.now(); },
    shouldIgnoreKey: (event: KeyboardEvent<HTMLTextAreaElement>) => {
      if (composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return true;
      if (event.key === 'Enter' && performance.now() - endedAt.current < 50) { event.preventDefault(); return true; }
      return false;
    },
  };
}
