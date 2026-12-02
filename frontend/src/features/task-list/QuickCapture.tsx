import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { useEffect, useRef, useState } from 'react';
import { Select } from '../../components/Select';
import * as api from './api';
import type { Capture, Task } from './types';
import { useImeGuard } from './useImeGuard';
import { InlineEdit } from './InlineEdit';
export function QuickCapture({ tasks, onSaved, notify }: {
  tasks: Task[]; onSaved: (taskId: string) => Promise<void>; notify: (message: string) => void;
}) {
  const [text, setText] = useState(''); const [busy, setBusy] = useState(false); const [saving, setSaving] = useState(false);
  const [capture, setCapture] = useState<Capture | null>(null); const [target, setTarget] = useState(''); const [title, setTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const confirming = useRef(false); const input = useRef<HTMLTextAreaElement>(null);
  const version = useRef(0); const mounted = useRef(true);
  const ime = useImeGuard();
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const cancel = () => {
    version.current++; if (capture) void api.cancelCapture(capture.token).catch((e: unknown) => notify(String(e)));
    setCapture(null); setEditingTitle(false);
  };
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
      setTarget('id' in task ? task.id : '__new__');
      setTitle('new_title' in task ? task.new_title : text.split('\n').find((line) => line.trim())!.trim());
    } catch (e) { if (version.current === current && mounted.current) notify(`识别失败：${String(e)}`); }
    finally { if (mounted.current) setBusy(false); }
  };
  const confirm = async () => {
    if (!capture || confirming.current || editingTitle || (target === '__new__' && !title.trim())) return;
    confirming.current = true; setSaving(true);
    try {
      const result = await api.confirmCapture(capture.token, target === '__new__' ? { new_title: title } : { id: target });
      setCapture(null); setText(''); await onSaved(result.taskId!);
    } catch (e) { notify(String(e)); } finally { confirming.current = false; setSaving(false); }
  };
  const activeTasks = tasks.filter((task) => task.status === 'active');
  return <div className="tl-capture">
    {capture && <div className="tl-capture-preview">
      <div className="tl-capture-destination">
        <strong>{target === '__new__' ? '新建' : '记入'}</strong>
        {editingTitle ? <InlineEdit initial={title} label="新任务标题" onSave={async (value) => { setTitle(value); return true; }}
          onClose={() => setEditingTitle(false)} /> : <span className="tl-capture-title" tabIndex={target === '__new__' ? 0 : undefined}
          title={target === '__new__' ? '双击编辑 · F2 编辑' : undefined}
          onDoubleClick={() => { if (target === '__new__' && !saving) setEditingTitle(true); }}
          onKeyDown={(event) => { if (event.key === 'F2' && target === '__new__' && !saving) { event.preventDefault(); setEditingTitle(true); } }}>
          「{target === '__new__' ? title : activeTasks.find((task) => task.id === target)?.title ?? '任务已不可用'}」</span>}
      </div>
      <span className="tl-capture-count">{capture.result.lines.length} 行{capture.result.waiting.length > 0 ? ` · 等 ${capture.result.waiting.join('、')}` : ''}</span>
      <div className="tl-preview-lines">{capture.result.lines.map((line, index) => <p key={index}><Icon name={line.kind} /> {line.text}</p>)}</div>
      <div className="tl-capture-actions">
        <button className="button primary" disabled={saving || editingTitle} onClick={() => void confirm()}>确认</button>
        {target !== '__new__' && <button className="tl-text-button" disabled={saving || editingTitle}
          onClick={() => setTarget('__new__')}>新建</button>}
        <Select label="换任务" triggerText="换任务" className="tl-capture-switch" value={target === '__new__' ? '' : target}
          disabled={saving || editingTitle || !activeTasks.length} onChange={(value) => { setTarget(value); input.current?.focus(); }}
          options={activeTasks.map((task) => ({ value: task.id, label: task.title }))} />
        <button className="tl-text-button" disabled={saving} onClick={cancel}>取消</button>
      </div>
    </div>}
    <form onSubmit={(event) => { event.preventDefault(); if (capture) void confirm(); else void submit(); }}>
      <span className="tl-capture-label">随手写</span><textarea ref={input} aria-label="随手写" placeholder="写一句，模型帮你找到任务…" rows={1} value={text} disabled={saving}
        onCompositionStart={ime.onCompositionStart} onCompositionEnd={ime.onCompositionEnd}
        onChange={(event) => { cancel(); setText(event.target.value); }} onKeyDown={(event) => {
          if (ime.shouldIgnoreKey(event)) return;
          if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); if (capture) void confirm(); else void submit(); }
          if (event.key === 'Escape') { event.stopPropagation(); cancel(); }
        }} />
      <IconButton type="submit" icon="plus" label="识别记录" title={busy ? '识别中…' : '识别记录（Enter）'} busy={busy} disabled={saving || !text.trim() || !!capture} />
    </form>
  </div>;
}
