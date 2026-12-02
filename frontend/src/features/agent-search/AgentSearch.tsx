import { useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { SettingsButton } from '../../components/SettingsButton';
import * as api from './api';
import { append, deleteMessages, emptyConversation, exportMarkdown, history, path, receive, switchBranch } from './conversation';
import { Process } from './Process';
import { Settings } from './Settings';
import { Icon } from './Icon';
import { useMarquee } from './useMarquee';
import type { Config, Conversation, Message } from './types';
import './agent-search.css';

export function AgentSearch({ active = true }: { active?: boolean }) {
  const [tree, setTree] = useState(emptyConversation); const treeRef = useRef(tree);
  const [config, setConfig] = useState<Config | null>(null); const [settings, setSettings] = useState(false);
  const [draft, setDraft] = useState(''); const [editing, setEditing] = useState<string | null>(null); const [editText, setEditText] = useState('');
  const [editWidth, setEditWidth] = useState(0);
  const [running, setRunning] = useState(false); const requestId = useRef<string | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(new Set<string>()); const anchor = useRef<string | null>(null);
  const chat = useRef<HTMLDivElement>(null); const following = useRef(true);
  const clearSelection = () => { setSelecting(false); setSelected(new Set()); };
  const marquee = useMarquee(chat, active && !running && editing === null, (ids) => { setSelected(ids); setSelecting(ids.size > 0); }, clearSelection);
  const update = (next: Conversation) => { treeRef.current = next; setTree(next); };
  useEffect(() => { let mounted = true; void api.loadConfig().then((value) => { if (mounted) setConfig(value); })
    .catch((failure: unknown) => { if (mounted) setError(String(failure)); }); return () => { mounted = false; }; }, []);
  useEffect(() => { if (following.current && active) chat.current?.scrollTo({ top: chat.current.scrollHeight }); }, [tree, active]);
  useEffect(() => { if (!active) return; const keydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') { setSelecting(false); setSelected(new Set()); setEditing(null); }
  }; window.addEventListener('keydown', keydown); return () => window.removeEventListener('keydown', keydown); }, [active]);
  const visible = path(tree); const structural = path(tree, true);
  const report = async (operation: () => Promise<unknown>) => { setError(''); try { await operation(); } catch (failure) { setError(String(failure)); } };
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  const copy = (text: string) => void report(async () => {
    await navigator.clipboard.writeText(text); setNotice('已复制');
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setNotice(''), 1800);
  });
  const startNewConversation = () => {
    if (running) return;
    update(emptyConversation()); setEditing(null); setEditText(''); setEditWidth(0);
    setSelecting(false); setSelected(new Set()); anchor.current = null; following.current = true;
    if (toastTimer.current) { clearTimeout(toastTimer.current); toastTimer.current = null; }
    setError(''); setNotice('');
  };
  const send = async (text: string, editId?: string) => {
    if (!text.trim() || requestId.current || !config?.modelProfile) return;
    const current = treeRef.current; const messages = history(current, editId);
    const result = editId ? append(current, text.trim(), current.nodes[editId]!.parentId) : append(current, text.trim());
    const id = crypto.randomUUID(); requestId.current = id;
    const assistant = result.tree.nodes[result.assistantId]!;
    result.tree.nodes[result.assistantId] = { ...assistant, requestId: id, model: config.modelProfile.model,
      protocol: config.modelProfile.mode, historyCount: messages.length };
    setRunning(true); setError(''); setNotice('');
    following.current = true; update(result.tree); setEditing(null); if (!editId) setDraft('');
    try { await api.run({ requestId: id, text: text.trim(), history: messages }, (event) => {
      if (requestId.current !== id) return;
      update(receive(treeRef.current, result.assistantId, event));
      if (event.type === 'done' || event.type === 'stopped' || event.type === 'error') { requestId.current = null; setRunning(false); }
    }); } catch (failure) {
      if (requestId.current === id) { update(receive(treeRef.current, result.assistantId, { type: 'error', message: String(failure) }));
        requestId.current = null; setRunning(false); }
    }
  };
  const remove = (ids: Set<string>) => { if (requestId.current) return; update(deleteMessages(treeRef.current, ids)); setSelected(new Set()); setSelecting(false); };
  const choose = (message: Message, shift: boolean) => {
    const next = new Set(selected); const start = visible.findIndex((node) => node.id === anchor.current); const end = visible.indexOf(message);
    if (shift && start >= 0) visible.slice(Math.min(start, end), Math.max(start, end) + 1).forEach((node) => next.add(node.id));
    else if (next.has(message.id)) next.delete(message.id); else next.add(message.id);
    anchor.current = message.id; setSelected(next);
  };
  const openUrl = (url: string) => void report(() => api.openUrl(url));
  const branch = (message: Message) => {
    const siblings = message.parentId ? tree.nodes[message.parentId]!.children : tree.roots;
    if (siblings.length < 2) return null;
    const index = siblings.indexOf(message.id);
    return <nav className="as-branch" aria-label="对话分支">
      <button disabled={running || editing !== null || index === 0} aria-label="上一个分支" onClick={() => change(siblings[index - 1]!)}>‹</button>
      <span>{index + 1} / {siblings.length}</span>
      <button disabled={running || editing !== null || index === siblings.length - 1} aria-label="下一个分支" onClick={() => change(siblings[index + 1]!)}>›</button>
    </nav>;
    function change(id: string) { update(switchBranch(treeRef.current, message.parentId, id)); setSelected(new Set()); setSelecting(false); }
  };
  return <main className="workspace agent-search">
    <header className="as-header"><h1>智能搜索</h1><div className="as-actions">
      <button className="as-icon-button" title="开始新对话" aria-label="开始新对话" disabled={running || (visible.length === 0 && !draft)}
        onClick={startNewConversation}><Icon name="plus" /></button>
      <button className="as-icon-button" title="保存对话" aria-label="保存对话" disabled={visible.length === 0}
        onClick={() => void report(() => api.exportFile(exportMarkdown(treeRef.current)))}><Icon name="save" /></button>
      <SettingsButton disabled={running || !config} label="搜索设置" onClick={() => setSettings(true)} />
    </div></header>
    {error && <div className="as-banner error-message" role="alert">{error}</div>}{notice && <div className="as-toast" role="status"><Icon name="check" />{notice}</div>}
    <div className={`as-chat ${marquee.box ? 'is-dragging' : ''}`} ref={chat} onPointerDown={marquee.onPointerDown}
      onClickCapture={marquee.onClickCapture} onScroll={() => { const element = chat.current!;
      following.current = element.scrollHeight - element.scrollTop - element.clientHeight < 40; }}>
      {marquee.box && <div className="as-marquee" style={marquee.box} aria-hidden="true" />}
      {visible.length === 0 && <div className="as-welcome"><h2>智能搜索</h2><p>输入问题，开始一次有来源的检索</p><small>对话仅在本次运行中保留</small></div>}
      {structural.map((message) => <div key={message.id} className={`as-message-wrap ${message.role}`}>
        {branch(message)}{!message.deleted && <article className={`as-message ${message.role} ${selected.has(message.id) ? 'selected' : ''}`}
          data-message-id={message.id} style={editing === message.id ? { minWidth: editWidth } : undefined}
          aria-label={`${message.role === 'user' ? '用户' : '助手'}消息`} tabIndex={selecting ? 0 : undefined}
          onClick={(event) => { if (selecting && !(event.target as HTMLElement).closest('button,a,summary,input,textarea')) choose(message, event.shiftKey); }}
          onKeyDown={(event) => { if (selecting && event.target === event.currentTarget && event.key === ' ') { event.preventDefault(); choose(message, event.shiftKey); } }}>
          {selecting && selected.has(message.id) && <span className="as-selection-mark" aria-hidden="true"><Icon name="check" /></span>}
          {message.role === 'assistant' && <Process message={message} openUrl={openUrl} />}
          {editing === message.id ? <form onSubmit={(event) => { event.preventDefault(); void send(editText, message.id); }}>
            <div className="as-edit-field"><span aria-hidden="true">{editText || ' '}{'\u200b'}</span>
              <textarea className="as-editor" aria-label="修改消息" value={editText} onChange={(event) => setEditText(event.target.value)} autoFocus /></div>
            <div className="as-edit-actions"><button type="button" className="as-icon-button as-edit-cancel" title="取消修改" aria-label="取消修改"
              onClick={() => setEditing(null)}><Icon name="close" /></button>
              <button className="as-icon-button as-edit-confirm" title="发送修改" aria-label="发送修改" disabled={!editText.trim()}><Icon name="check" /></button></div></form>
            : message.role === 'user' ? <div className="as-user-text">{message.text}</div> : <div className="as-markdown">
              <Markdown remarkPlugins={[remarkGfm]} skipHtml disallowedElements={['img']} components={{ a: ({ href, children }) =>
                <button className="as-link" onClick={() => { if (href && /^https?:\/\//i.test(href)) openUrl(href); }}>{children}</button> }}>{message.text}</Markdown>
              {!message.text && message.status === 'running' && <p className="as-muted">正在整理结果…</p>}
              {message.sources.length > 0 && <div className="as-citations">来源：{message.sources.map((source) => <button key={source.id} className="as-link"
                title={source.title} aria-label={`定位来源 ${source.id}`}
                onClick={() => { const element = document.getElementById(`source-${message.id}-${source.id}`);
                  const details = element?.closest('details'); if (details) details.open = true; element?.scrollIntoView({ block: 'nearest' }); }}>
                [{source.id}]</button>)}</div>}
            </div>}
          {message.error && <p className="error-message" role="alert">{message.error}</p>}
          {!selecting && editing !== message.id && <div className="as-message-tools">
            <button disabled={!message.text} onClick={() => copy(message.text)}>复制</button>
            {message.role === 'user' && <button disabled={running || editing !== null} onClick={(event) => {
              setEditWidth(event.currentTarget.closest('article')!.getBoundingClientRect().width);
              setEditing(message.id); setEditText(message.text); }}>修改</button>}
            <button disabled={running || editing !== null} onClick={() => remove(new Set([message.id]))}>删除</button>
            <button className="as-hover-select" aria-label="选择消息" title="选择消息，也可从空白处拖框多选" disabled={running || editing !== null}
              onClick={() => { setSelecting(true); setSelected(new Set([message.id])); anchor.current = message.id; }}><Icon name="select" /></button>
          </div>}
        </article>}
      </div>)}
    </div>
    {selecting && <div className="as-multi" role="toolbar" aria-label="消息多选"><span>已选 {selected.size} 条</span><div className="as-actions">
      <button className="button primary" disabled={!selected.size} onClick={() => copy(visible.filter((node) => selected.has(node.id))
        .map((node) => `## ${node.role === 'user' ? '用户' : '助手'}\n\n${node.text}`).join('\n\n'))}>复制选中</button>
      <button className="button" disabled={!selected.size || running} onClick={() => remove(selected)}>删除选中</button>
      <button className="button" onClick={() => { setSelecting(false); setSelected(new Set()); }}>取消</button></div></div>}
    <form className="as-composer" onSubmit={(event) => { event.preventDefault(); if (!running) void send(draft); }}>
      <textarea aria-label="输入问题" placeholder="输入问题…" value={draft} disabled={editing !== null} onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault(); if (!running && !editing) void send(draft); } }} />
      <div className="as-send-row"><small>{!config?.modelProfile ? '请先配置模型' : 'Enter 发送 · Shift+Enter 换行'}</small>
        {running ? <button type="button" className="button primary" onClick={() => void report(() => api.stop(requestId.current!))}>停止</button>
          : <button className="as-send-button" title="发送" aria-label="发送" disabled={!config?.modelProfile || !draft.trim() || editing !== null}><Icon name="send" /></button>}</div>
    </form>
    {settings && config && <Settings config={config} onSave={setConfig} onClose={() => setSettings(false)} />}
  </main>;
}
