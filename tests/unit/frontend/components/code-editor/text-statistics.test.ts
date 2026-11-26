import { describe, expect, it } from 'vitest';
import { textStatistics } from '@/components/code-editor/text-statistics';

describe('editor statistics', () => {
  it.each(['', 'ascii', '中文😀\nnext', '\ud800a\udc00', '😀'.repeat(30000)])('counts code points without materializing an array', (text) => {
    expect(textStatistics(text, 7)).toEqual({ lines: 7, characters: Array.from(text).length });
  });
});
