import './CodeEditor.css';
import { useEffect, useRef } from 'react';
import { basicSetup } from 'codemirror';
import { editorSearch } from './editor-search';
import { Compartment, EditorSelection, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { codeFolding, HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { json } from '@codemirror/lang-json';
import { lintGutter, setDiagnostics } from '@codemirror/lint';
export type TextError = { message: string; line: number; column: number; offset: number };
import { jsonContext } from './json-context';
import { textStatistics, type TextStatistics } from './text-statistics';
import { JsonFolding, type FoldActions, type FoldStatus } from './json-folding';

type Props = {
  value: string;
  onChange: (text: string) => void;
  onStatisticsChange?: (statistics: TextStatistics) => void;
  onFoldAllReady?: (actions: FoldActions | null) => void;
  onFoldStatusChange?: (status: FoldStatus) => void;
  highlighted?: boolean;
  contextEnabled?: boolean;
  error?: TextError | null;
  label: string;
  placeholder: string;
};

const colors = HighlightStyle.define([
  { tag: tags.propertyName, color: 'var(--syntax-property)' },
  { tag: tags.string, color: 'var(--syntax-string)' },
  { tag: tags.number, color: 'var(--syntax-number)' },
  { tag: tags.bool, color: 'var(--syntax-bool)' },
  { tag: tags.null, color: 'var(--syntax-null)' },
  { tag: tags.punctuation, color: 'var(--syntax-punctuation)' },
]);

export function CodeEditor({ value, onChange, onStatisticsChange, onFoldAllReady, onFoldStatusChange,
  highlighted = false, contextEnabled = false, error, label, placeholder }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const callback = useRef(onChange);
  const statisticsCallback = useRef(onStatisticsChange);
  const synchronizedText = useRef('');
  const foldAllCallback = useRef(onFoldAllReady);
  const foldStatusCallback = useRef(onFoldStatusChange);
  const externalUpdate = useRef(false);
  const language = useRef(new Compartment());
  const context = useRef(new Compartment());

  useEffect(() => { callback.current = onChange; }, [onChange]);
  useEffect(() => { statisticsCallback.current = onStatisticsChange; }, [onStatisticsChange]);
  useEffect(() => { foldAllCallback.current = onFoldAllReady; }, [onFoldAllReady]);
  useEffect(() => { foldStatusCallback.current = onFoldStatusChange; }, [onFoldStatusChange]);

  useEffect(() => {
    if (!container.current) return;
    synchronizedText.current = '';
    const editor = new EditorView({
      parent: container.current,
      state: EditorState.create({
        extensions: [
          basicSetup,
          editorSearch,
          codeFolding({
            preparePlaceholder: (state, range) => folding.summary(state, range),
            placeholderDOM: (editor, unfold, summary: string) => {
              const placeholder = document.createElement('span');
              placeholder.className = 'cm-foldPlaceholder';
              placeholder.textContent = summary;
              placeholder.setAttribute('aria-label', editor.state.phrase('folded code'));
              placeholder.title = editor.state.phrase('unfold');
              placeholder.addEventListener('click', unfold);
              return placeholder;
            },
          }),
          lintGutter(),
          EditorView.lineWrapping,
          language.current.of([]),
          context.current.of([]),
          syntaxHighlighting(colors),
          EditorView.contentAttributes.of({ 'aria-label': label, 'aria-multiline': 'true', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            folding.invalidate();
            const text = externalUpdate.current ? synchronizedText.current : update.state.doc.toString();
            synchronizedText.current = text;
            statisticsCallback.current?.(textStatistics(text, update.state.doc.lines));
            if (!externalUpdate.current) callback.current(text);
          }),
        ],
      }),
    });
    const folding = new JsonFolding(editor, (status) => foldStatusCallback.current?.(status));
    view.current = editor;
    foldAllCallback.current?.(folding);
    return () => { folding.invalidate(); foldAllCallback.current?.(null); editor.destroy(); view.current = null; };
  }, [label]);

  useEffect(() => {
    const editor = view.current;
    if (!editor || synchronizedText.current === value) return;
    externalUpdate.current = true;
    synchronizedText.current = value;
    try {
      editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: value } });
    } finally { externalUpdate.current = false; }
  }, [value]);

  useEffect(() => { view.current?.dispatch({ effects: language.current.reconfigure(highlighted ? json() : []) }); }, [highlighted]);

  useEffect(() => { view.current?.dispatch({ effects: context.current.reconfigure(contextEnabled ? jsonContext(colors) : []) }); }, [contextEnabled]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const from = Math.min(error?.offset ?? 0, editor.state.doc.length);
    editor.dispatch(setDiagnostics(editor.state, error ? [{ from, to: Math.min(from + 1, editor.state.doc.length), severity: 'error', message: error.message }] : []));
    if (error) editor.dispatch({ selection: EditorSelection.cursor(from), effects: EditorView.scrollIntoView(from, { y: 'center' }) });
  }, [error]);

  return <div className={`editor-shell${error ? ' has-error' : ''}`}>
    {!value && <div className="editor-placeholder" aria-hidden="true">{placeholder}</div>}
    <div className="editor-mount" ref={container} />
  </div>;
}
