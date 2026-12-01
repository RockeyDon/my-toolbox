import { useEffect, useRef, useState } from 'react';
import { Select } from '../../components/Select';
import * as api from './api';
import type { Capture, Task } from './types';
import { useImeGuard } from './useImeGuard';
export function QuickCapture({ tasks, onSaved, notify }: {
  tasks: Task[]; onSaved: (taskId: string) => Promise<void>; notify: (message: string) => void;
}) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false);
  const [capture, setCapture] = useState<Capture | null>(null); const [target, setTarget] = useState(''); const [title, setTitle] = useState('');
  const version = useRef(0); const mounted = useRef(true);
  const ime = useImeGuard();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const cancel = () => { version.current++; if (capture) void api.cancelCapture(capture.token).catch((e: unknown) => notify(String(e))); setCapture(null); };
  const submit = async () => {
    if (!text.trim() || busy || saving) return;
    const current = ++version.current; setBusy(true);
    try {
      let config: api.Config;
      try { config = await api.loadConfig(); }
      catch (e) {
        if (version.current === current && mounted.current) notify(`模型配置读取失败：${String(e)}`);
        return;
      }
      if (version.current !== current || !mounted.current) return;
      if (!config.modelProfile) { notify('请先在设置中配置识别模型'); return; }
      const result = await api.recognizeCapture(text);
      if (version.current !== current || !mounted.current) { await api.cancelCapture(result.token); return; }
      setCapture(result); const task = result.result.task;
      setTarget('id' in task ? task.id : '__new__'); setTitle('new_title' in task ? task.new_title : '');
    } catch (e) { if (version.current === current && mounted.current) notify(`识别失败：${String(e)}`); }
    finally { if (mounted.current) setBusy(false); }
  };
  const confirm = async () => {
    if (!capture || saving || (target === '__new__' && !title.trim())) return;
    setSaving(true);
    try {
      const result = await api.confirmCapture(capture.token, target === '__new__' ? { new_title: title } : { id: target });
      setCapture(null); setText(''); await onSaved(result.taskId!);
    } catch (e) { notify(String(e)); } finally { setSaving(false); }
  };
  return <div className="tl-capture">
    {capture && <div className="tl-capture-preview"><strong>写到</strong>
      <Select label="随手写目标任务" value={target} onChange={setTarget} disabled={saving}
        options={[...tasks.filter((task) => task.status === 'active').map((t) => ({ value: t.id, label: t.title })), { value: '__new__', label: '新建任务…' }]} />
      {target === '__new__' && <input aria-label="新任务标题" value={title} disabled={saving} onChange={(event) => setTitle(event.target.value)} />}
      <span>{capture.result.lines.length} 行{capture.result.waiting.length > 0 ? ` · 等 ${capture.result.waiting.join('、')}` : ''}</span>
      <button className="button primary" disabled={saving} onClick={() => void confirm()}>确认写入</button>
      <button className="tl-text-button" disabled={saving} onClick={cancel}>取消</button>
      <div className="tl-preview-lines">{capture.result.lines.map((line, index) => <p key={index}>{({ todo: '□', note: '≡', ask: '?' })[line.kind]} {line.text}</p>)}</div>
    </div>}
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <span className="tl-capture-label">随手写</span><textarea aria-label="随手写" placeholder="写一句，模型帮你找到任务…" rows={1} value={text} disabled={saving}
        onCompositionStart={ime.onCompositionStart} onCompositionEnd={ime.onCompositionEnd}
        onChange={(event) => { cancel(); setText(event.target.value); }} onKeyDown={(event) => {
          if (ime.shouldIgnoreKey(event)) return;
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (!capture) void submit(); }
          if (event.key === 'Escape') { event.stopPropagation(); cancel(); }
        }} />
      <button className="button" disabled={busy || saving || !text.trim() || !!capture}>{busy ? '识别中…' : '发送 ↵'}</button>
    </form>
  </div>;
}
