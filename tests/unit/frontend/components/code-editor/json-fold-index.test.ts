import { describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { ensureSyntaxTree } from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { createFoldIndex, foldSummary, type FoldIndex } from '@/components/code-editor/json-fold-index';

function indexOf(value: unknown) {
  const state = EditorState.create({ doc: JSON.stringify(value, null, 2), extensions: [json()] });
  const tree = ensureSyntaxTree(state, state.doc.length, 1000)!;
  const builder = createFoldIndex(state, tree);
  let next = builder.next();
  let yields = 0;
  while (!next.done) { yields++; next = builder.next(); }
  return { state, tree, index: next.value as FoldIndex, yields };
}

describe('JSON fold index', () => {
  it('counts direct children and produces previews without parsing container substrings', () => {
    const value = { outer: { inner: [1, true, null, { value: 4 }] }, empty: [], text: '中文😀' };
    const parse = vi.spyOn(JSON, 'parse');
    const { state, index } = indexOf(value);
    expect(index.entries.map((entry) => entry.summary)).toEqual([
      'object: 3 {"outer": {…}, "empty": […], "text": str "中文😀"}',
      'object: 1 {"inner": […]}',
      'array: 4 [1, true, null, …]',
      'object: 1 {"value": 4}',
    ]);
    expect(parse.mock.calls.every(([source]) => source.startsWith('"'))).toBe(true);
    parse.mockRestore();
    for (const entry of index.entries) expect(foldSummary(state, entry)).toBe(entry.summary);
    expect(index.entries.map((entry) => entry.from)).toEqual(index.entries.map((entry) => entry.from).sort((left, right) => left - right));
  });

  it('visits each syntax node exactly once across nested and wide containers', () => {
    let value: unknown = Array.from({ length: 1000 }, (_, number) => ({ number }));
    for (let depth = 0; depth < 60; depth++) value = { child: value };
    const { tree, index, yields } = indexOf(value);
    let nodes = 0;
    tree.iterate({ enter: () => { nodes++; } });
    expect(index.visitedNodes).toBe(nodes);
    expect(yields).toBe(nodes);
    expect(index.entries).toHaveLength(1061);
  });

  it('bounds source reads for long keys and strings and keeps surrogate pairs intact', () => {
    const text = `${'😀'.repeat(24)}tail`;
    const { index } = indexOf([text, '\n"\\中文', 'a'.repeat(100000)]);
    expect(index.entries[0]?.summary).toContain(`str "${'😀'.repeat(24)}…"`);
    expect(index.entries[0]?.summary).not.toContain('tail');
    expect(index.entries[0]?.summary).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/u);
    const { state } = indexOf({ ['k'.repeat(100000)]: 'a'.repeat(100000) });
    const slice = vi.spyOn(state.doc, 'sliceString');
    const builder = createFoldIndex(state);
    let next = builder.next();
    while (!next.done) next = builder.next();
    expect(slice.mock.calls.every(([from, to]) => to !== undefined && to - from <= 312)).toBe(true);
    slice.mockRestore();
  });

  it('handles empty containers and escaped Unicode previews', () => {
    expect(indexOf({}).index.entries).toEqual([]);
    expect(indexOf([]).index.entries).toEqual([]);
    const state = EditorState.create({ doc: '["\\ud83d\\ude00\\u4e2d\\n", {}, []]', extensions: [json()] });
    ensureSyntaxTree(state, state.doc.length, 1000);
    const builder = createFoldIndex(state);
    let next = builder.next();
    while (!next.done) next = builder.next();
    expect(next.value.entries[0]?.summary).toBe('array: 3 [str "😀中\\n", {…}, […]]');
  });
});
