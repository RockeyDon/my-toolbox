import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { codeFolding, ensureSyntaxTree, foldedRanges } from '@codemirror/language';
import * as language from '@codemirror/language';
import { json } from '@codemirror/lang-json';
import { JsonFolding, type FoldStatus } from '@/components/code-editor/json-folding';

vi.mock('@codemirror/language', async (importOriginal) => ({ ...await importOriginal<typeof import('@codemirror/language')>() }));

function editor(value: unknown) {
  const statuses: FoldStatus[] = [];
  const view = {
    state: EditorState.create({ doc: JSON.stringify(value, null, 2), extensions: [json(), codeFolding()] }),
    dispatch: vi.fn((spec: TransactionSpec) => { view.state = view.state.update(spec).state; }),
  };
  const folding = new JsonFolding(view as unknown as EditorView, (status) => statuses.push(status));
  return { view, folding, statuses };
}

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('batched JSON folding', () => {
  it('commits all nested fold states together and supports repeat collapse', () => {
    vi.useFakeTimers();
    const { view, folding, statuses } = editor({ outer: { inner: [1, 2] }, sibling: [3] });
    folding.fold();
    folding.fold();
    expect(view.dispatch).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(view.dispatch).toHaveBeenCalledTimes(1);
    expect(foldedRanges(view.state).size).toBe(4);
    expect(statuses[0]).toBe('preparing');
    expect(statuses.at(-1)).toBe('idle');
    folding.unfold();
    expect(foldedRanges(view.state).size).toBe(0);
    folding.fold();
    vi.runAllTimers();
    expect(foldedRanges(view.state).size).toBe(4);
  });

  it('shows delayed preparation status and cancels unfinished parsing without committing', () => {
    vi.useFakeTimers();
    const { view, folding, statuses } = editor({ outer: { value: 1 } });
    vi.spyOn(language, 'ensureSyntaxTree').mockReturnValue(null);
    folding.fold();
    vi.advanceTimersByTime(149);
    expect(statuses).toEqual(['preparing']);
    vi.advanceTimersByTime(1);
    expect(statuses.at(-1)).toBe('working');
    folding.invalidate();
    vi.runAllTimers();
    expect(statuses.at(-1)).toBe('idle');
    expect(view.dispatch).not.toHaveBeenCalled();
  });

  it('rejects stale work when the document changes and rebuilds for the new version', () => {
    vi.useFakeTimers();
    const { view, folding } = editor({ before: [1] });
    folding.fold();
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '{"after":[2,3]}' } });
    vi.runAllTimers();
    expect(foldedRanges(view.state).size).toBe(0);
    folding.invalidate();
    folding.fold();
    vi.runAllTimers();
    expect(foldedRanges(view.state).size).toBe(2);
    expect(folding.summary(view.state, { from: 1, to: view.state.doc.length - 1 })).toContain('"after"');
  });

  it('reuses only the current document index and bounds parsing time slices', () => {
    vi.useFakeTimers();
    const { view, folding } = editor(Array.from({ length: 200 }, (_, value) => ({ value })));
    ensureSyntaxTree(view.state, view.state.doc.length, 1000);
    const parse = vi.spyOn(language, 'ensureSyntaxTree');
    folding.fold();
    vi.runAllTimers();
    expect(parse.mock.calls.every(([, , timeout]) => timeout === 5)).toBe(true);
    const calls = parse.mock.calls.length;
    folding.unfold();
    folding.fold();
    vi.runAllTimers();
    expect(parse).toHaveBeenCalledTimes(calls);
    folding.invalidate();
    folding.fold();
    vi.runAllTimers();
    expect(parse.mock.calls.length).toBeGreaterThan(calls);
  });
});
