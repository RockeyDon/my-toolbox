import { useState, type KeyboardEvent } from 'react';
import { useImeGuard } from './useImeGuard';
export function Composer({ placeholder, onSubmit, initial = '', label, onCancel }: {
  placeholder: string; onSubmit: (text: string) => Promise<boolean>; initial?: string; label?: string; onCancel?: () => void;
}) {
  const [text, setText] = useState(initial); const [busy, setBusy] = useState(false);
  const ime = useImeGuard();
  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true); try { if (await onSubmit(text)) setText(''); } finally { setBusy(false); }
  };
  const key = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (ime.shouldIgnoreKey(event)) return;
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void submit(); }
    if (event.key === 'Escape') { event.stopPropagation(); onCancel?.(); }
  };
  return <form className="tl-composer" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <textarea aria-label={label ?? placeholder} value={text} placeholder={placeholder} rows={text.includes('\n') ? 3 : 1} disabled={busy}
      onChange={(event) => setText(event.target.value)} onCompositionStart={ime.onCompositionStart} onCompositionEnd={ime.onCompositionEnd} onKeyDown={key} />
    <button type="submit" className="tl-icon-button" aria-label="保存输入" disabled={busy || !text.trim()}>{busy ? '…' : '↵'}</button>
    {onCancel && <button type="button" className="tl-icon-button" aria-label="取消输入" onClick={onCancel}>×</button>}
  </form>;
}
