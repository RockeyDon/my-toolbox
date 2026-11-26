import { describe, expect, it } from 'vitest';
import { emptyTypewriter, enqueue, flush, formatSeconds, step } from '@/features/prompt-debug/typewriter';

describe('typewriter', () => {
  it('reveals at least two characters per frame', () => {
    const state = step(enqueue(emptyTypewriter(), 'abc'));
    expect(state).toEqual({ shown: 'ab', pending: 'c' });
  });
  it('speeds up for long backlogs', () => {
    const state = step(enqueue(emptyTypewriter(), 'x'.repeat(80)));
    expect(state.shown.length).toBe(10);
  });
  it('keeps surrogate pairs intact', () => {
    expect(step(enqueue(emptyTypewriter(), '😀😀😀')).shown).toBe('😀😀');
  });
  it('flushes remaining text', () => {
    expect(flush({ shown: 'a', pending: 'bc' })).toEqual({ shown: 'abc', pending: '' });
  });
  it('formats seconds with two decimals', () => {
    expect(formatSeconds(820)).toBe('0.82s');
    expect(formatSeconds(3450)).toBe('3.45s');
  });
});
