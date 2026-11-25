import type { Text } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { ensureSyntaxTree, foldEffect, foldedRanges, unfoldAll, unfoldEffect } from '@codemirror/language';
import { createFoldIndex, foldSummary, type FoldIndex, type FoldRange } from './json-fold-index';

export type FoldStatus = 'idle' | 'preparing' | 'working';
export type FoldActions = { fold: () => void; unfold: () => void };

export class JsonFolding implements FoldActions {
  private cache: { doc: Text; index: FoldIndex } | null = null;
  private task: { doc: Text; builder?: ReturnType<typeof createFoldIndex> } | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private statusTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private view: EditorView, private status: (status: FoldStatus) => void) {}

  fold = () => {
    if (this.task) return;
    this.task = { doc: this.view.state.doc };
    this.status('preparing');
    this.statusTimer = setTimeout(() => this.status('working'), 150);
    this.timer = setTimeout(this.step, 0);
  };

  unfold = () => { this.cancel(); unfoldAll(this.view); };

  invalidate() { this.cancel(); this.cache = null; }

  cancel() {
    clearTimeout(this.timer);
    clearTimeout(this.statusTimer);
    if (this.task) { this.task = null; this.status('idle'); }
  }

  summary = (state: Parameters<typeof foldSummary>[0], range: FoldRange) => {
    const cached = this.cache?.doc === state.doc ? this.cache.index.summaries.get(range.from) : undefined;
    return cached?.to === range.to ? cached.summary : foldSummary(state, range);
  };

  private step = () => {
    const task = this.task;
    if (!task || task.doc !== this.view.state.doc) { this.cancel(); return; }
    try {
      if (this.cache?.doc === task.doc) { this.commit(this.cache.index); return; }
      const deadline = performance.now() + 5;
      if (!task.builder) {
        const tree = ensureSyntaxTree(this.view.state, task.doc.length, 5);
        if (!tree) { this.timer = setTimeout(this.step, 0); return; }
        task.builder = createFoldIndex(this.view.state, tree);
      }
      while (performance.now() < deadline) {
        const next = task.builder.next();
        if (next.done) { this.cache = { doc: task.doc, index: next.value }; this.commit(next.value); return; }
      }
      this.timer = setTimeout(this.step, 0);
    } catch (error) { this.cancel(); throw error; }
  };

  private commit(index: FoldIndex) {
    const effects = [];
    foldedRanges(this.view.state).between(0, this.view.state.doc.length, (from, to) => { effects.push(unfoldEffect.of({ from, to })); });
    for (const entry of index.entries) effects.push(foldEffect.of(entry));
    effects.push(EditorView.scrollIntoView(0, { y: 'start' }));
    this.view.dispatch({ effects });
    this.cancel();
  }
}
