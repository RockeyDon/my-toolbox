import { createElement, type FormEvent, type KeyboardEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useImeGuard } from '../../../../frontend/src/components/useImeGuard';

function guard() {
  let result!: ReturnType<typeof useImeGuard>;
  function Harness() { result = useImeGuard(); return null; }
  renderToStaticMarkup(createElement(Harness));
  return result;
}

function key(key = 'Enter', nativeEvent = {}, shiftKey = false) {
  return { key, nativeEvent, shiftKey, preventDefault: vi.fn() } as unknown as KeyboardEvent<HTMLElement>;
}

afterEach(() => vi.restoreAllMocks());

describe('shared IME submission guard', () => {
  it('blocks tracked composition, native composition and legacy 229 Enter', () => {
    const ime = guard();
    for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
      const event = key('Enter', nativeEvent);
      expect(ime.shouldIgnoreKey(event)).toBe(true);
      expect(event.preventDefault).toHaveBeenCalledOnce();
    }
    ime.onCompositionStart();
    const event = key();
    expect(ime.shouldIgnoreKey(event)).toBe(true);
    expect(event.preventDefault).toHaveBeenCalledOnce();
  });

  it('blocks the trailing Enter for 50ms, then allows normal keys and Shift+Enter', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const ime = guard(); ime.onCompositionEnd();
    now.mockReturnValue(149);
    expect(ime.shouldIgnoreKey(key())).toBe(true);
    for (const name of ['Escape', 'ArrowDown', 'ArrowUp']) expect(ime.shouldIgnoreKey(key(name))).toBe(false);
    now.mockReturnValue(150);
    for (const event of [key(), key('Enter', {}, true)]) {
      expect(ime.shouldIgnoreKey(event)).toBe(false);
      expect(event.preventDefault).not.toHaveBeenCalled();
    }
  });

  it('cancels form submission during composition and its trailing window only', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(100);
    const ime = guard();
    const event = () => ({ preventDefault: vi.fn(), stopPropagation: vi.fn() }) as unknown as FormEvent<HTMLFormElement>;
    ime.onCompositionStart();
    const composing = event(); ime.formProps.onSubmitCapture(composing);
    expect(composing.preventDefault).toHaveBeenCalledOnce(); expect(composing.stopPropagation).toHaveBeenCalledOnce();
    ime.onCompositionEnd();
    const trailing = event(); ime.formProps.onSubmitCapture(trailing);
    expect(trailing.preventDefault).toHaveBeenCalledOnce();
    now.mockReturnValue(150);
    const normal = event(); ime.formProps.onSubmitCapture(normal);
    expect(normal.preventDefault).not.toHaveBeenCalled(); expect(normal.stopPropagation).not.toHaveBeenCalled();
  });
});
