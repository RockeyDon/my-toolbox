import { useRef, type FormEvent, type KeyboardEvent } from 'react';

export function useImeGuard() {
  const composing = useRef(false);
  const endedAt = useRef(-Infinity);
  const recentlyEnded = () => performance.now() - endedAt.current < 50;
  const onCompositionStart = () => { composing.current = true; };
  const onCompositionEnd = () => { composing.current = false; endedAt.current = performance.now(); };
  const shouldIgnoreKey = (event: KeyboardEvent<HTMLElement>) => {
    const ignore = composing.current || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229
      || (event.key === 'Enter' && recentlyEnded());
    if (ignore && event.key === 'Enter') event.preventDefault();
    return ignore;
  };
  return {
    onCompositionStart, onCompositionEnd, shouldIgnoreKey,
    formProps: {
      onCompositionStart, onCompositionEnd,
      onKeyDownCapture: (event: KeyboardEvent<HTMLFormElement>) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) shouldIgnoreKey(event);
      },
      onSubmitCapture: (event: FormEvent<HTMLFormElement>) => {
        if (composing.current || recentlyEnded()) { event.preventDefault(); event.stopPropagation(); }
      },
    },
  };
}
