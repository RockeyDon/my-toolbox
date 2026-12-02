import { useLayoutEffect, useRef, useState } from 'react';
import { useImeGuard } from '../../components/useImeGuard';

export function InlineEdit({ initial, label, multiline = false, onSave, onClose }: {
  initial: string; label: string; multiline?: boolean; onSave: (text: string) => Promise<boolean>; onClose: () => void;
}) {
  const [text, setText] = useState(initial); const [busy, setBusy] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null); const saving = useRef(false); const cancelled = useRef(false);
  const ime = useImeGuard();
  useLayoutEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  useLayoutEffect(() => { const element = input.current; if (element) { element.style.height = '0px'; element.style.height = `${element.scrollHeight}px`; } }, [text]);
  const save = async () => {
    if (saving.current || cancelled.current) return;
    if (text === initial) { onClose(); return; }
    if (!text.trim()) { input.current?.focus(); return; }
    saving.current = true; setBusy(true);
    try { if (await onSave(text)) onClose(); else input.current?.focus(); }
    finally { saving.current = false; setBusy(false); }
  };
  return <textarea ref={input} className="tl-inline-edit" aria-label={label} aria-busy={busy} value={text} rows={1} readOnly={busy}
    onChange={(event) => setText(multiline ? event.target.value : event.target.value.replace(/\n/g, ' '))} onBlur={() => void save()}
    onCompositionStart={ime.onCompositionStart} onCompositionEnd={ime.onCompositionEnd}
    onKeyDown={(event) => {
      if (ime.shouldIgnoreKey(event)) return;
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelled.current = true; onClose(); }
      if (event.key === 'Enter' && !(multiline && event.shiftKey)) { event.preventDefault(); void save(); }
    }} />;
}
