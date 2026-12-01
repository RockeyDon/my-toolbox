import { SettingsButton } from '../../components/SettingsButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Composer } from './Composer';
import { TaskCard } from './TaskCard';
import { WaitingPanel } from './WaitingPanel';
import { QuickCapture } from './QuickCapture';
import { SearchPalette } from './SearchPalette';
import { Timeline } from './Timeline';
import { ModelSettings } from './ModelSettings';
import { useTaskDrag } from './useTaskDrag';
import { partition, recentTask, summary, waiting } from './selectors';
import * as api from './api';
import type { Action, Mutation, Task } from './types';
import './task-list.css';

type Notice = { message: string; token?: string; key: number };
export function TaskList({ active = true }: { active?: boolean }) {
  const [tasks, setTasks] = useState<Task[]>([]); const [loaded, setLoaded] = useState(false); const [loadError, setLoadError] = useState('');
  const [view, setView] = useState<'list' | 'timeline'>('list'); const [now, setNow] = useState(() => new Date());
  const [expanded, setExpanded] = useState<Set<string>>(new Set()); const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [sunkOpen, setSunkOpen] = useState(false); const [doneOpen, setDoneOpen] = useState(false);
  const [settings, setSettings] = useState(false); const [searchOpen, setSearchOpen] = useState(false); const [creating, setCreating] = useState(false);
  const [editingWaiting, setEditingWaiting] = useState<string | null>(null); const [complete, setComplete] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null); const [offset, setOffset] = useState(0);
  const [location, setLocation] = useState<{ taskId: string; lineId: string | null; key: number } | null>(null);
  const [archive, setArchive] = useState<string | null>(null);
  const root = useRef<HTMLElement>(null); const list = useRef<HTMLDivElement>(null);
  const drawerDrag = useRef<{ y: number; moved: boolean } | null>(null);
  const searchScroll = useRef(0); const searchLocated = useRef(false);
  const fetchVersion = useRef(0); const queue = useRef<Promise<unknown>>(Promise.resolve()); const mounted = useRef(true);
  const notify = useCallback((message: string, token?: string) => setNotice({ message, token, key: Date.now() }), []);
  const refresh = useCallback(async () => {
    const version = ++fetchVersion.current;
    const result = await api.load();
    if (version === fetchVersion.current && mounted.current) { setTasks(result); setLoaded(true); setLoadError(''); }
  }, []);
  useEffect(() => { mounted.current = true; void refresh().catch((e: unknown) => setLoadError(String(e)));
    return () => { mounted.current = false; }; }, [refresh]);
  useEffect(() => { const update = () => setNow(new Date()); const timer = setInterval(update, 30000);
    addEventListener('focus', update); return () => { clearInterval(timer); removeEventListener('focus', update); }; }, []);
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice((current) => current?.key === notice.key ? null : current), 5000);
    return () => clearTimeout(timer); }, [notice]);
  const locate = useCallback((taskId: string, lineId: string | null = null) => {
    const groups = partition(tasks, now);
    if (groups.sunk.some((task) => task.id === taskId)) setSunkOpen(true);
    if (groups.done.some((task) => task.id === taskId)) setDoneOpen(true);
    setView('list'); setArchive(taskId); searchLocated.current = true;
    setExpanded((old) => new Set(old).add(taskId)); setCollapsed((old) => { const next = new Set(old); next.delete(taskId); return next; });
    setLocation({ taskId, lineId, key: Date.now() });
  }, [tasks, now]);
  useEffect(() => {
    if (!location || !active || view !== 'list') return;
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(location.lineId ? `tl-line-${location.lineId}` : `tl-task-${location.taskId}`);
      element?.scrollIntoView({ block: 'center', behavior: 'smooth' }); element?.classList.add('tl-located');
    });
    const timer = setTimeout(() => document.querySelectorAll('.tl-located').forEach((node) => node.classList.remove('tl-located')), 1800);
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); };
  }, [location, active, view, tasks]);
  const mutate = useCallback((action: Action): Promise<Mutation | null> => {
    const run = async () => {
      try {
        const result = await api.mutate(action);
        try { await refresh(); } catch (e) {
          if (mounted.current) { setTasks(result.tasks); setLoadError(`内容已保存，重新加载失败：${String(e)}`); }
        }
        if (result.token) notify(action.type === 'complete' ? '已完成' : '已删除', result.token);
        if (action.type === 'undo') setNotice(null);
        return result;
      } catch (e) { notify(String(e)); return null; }
    };
    const promise = queue.current.then(run, run); queue.current = promise; return promise;
  }, [notify, refresh]);
  const write = async (taskId: string, text: string) => {
    let config: api.Config;
    try { config = await api.loadConfig(); }
    catch (e) { notify(`模型配置读取失败：${String(e)}`); return false; }
    const result = await mutate({ type: 'addLine', taskId, text });
    if (!result?.lineId) return false;
    if (!config.modelProfile) return true;
    void api.recognizeLine(result.lineId).then(async (recognized) => {
      if (recognized) await refresh();
    }).catch((e: unknown) => notify(`识别失败，原文已保存：${String(e)}`));
    return true;
  };
  const openSearch = useCallback(() => { searchScroll.current = list.current?.scrollTop ?? 0; searchLocated.current = false; setSearchOpen(true); }, []);
  const closeSearch = () => { setSearchOpen(false); if (!searchLocated.current && list.current) list.current.scrollTop = searchScroll.current; };
  const groups = partition(tasks, now); const current = recentTask(tasks);
  const requestComplete = useCallback((taskId: string) => {
    const task = tasks.find((t) => t.id === taskId);
    if (task?.lines.some((line) => line.kind === 'todo' && !line.checkedAt)) setComplete(taskId);
    else void mutate({ type: 'complete', taskId });
  }, [tasks, mutate]);
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      if (event.isComposing || !(event.metaKey || event.ctrlKey)) return;
      if (settings || searchOpen || editingWaiting || complete) return;
      const input = (event.target as HTMLElement).closest('input,textarea,[contenteditable=true]');
      if (event.key.toLowerCase() === 'f') { event.preventDefault(); openSearch(); }
      else if (event.key.toLowerCase() === 'n' && !input) { event.preventDefault(); setView('list'); setCreating(true); }
      else if (event.key === ',') { event.preventDefault(); setSettings(true); }
      else if (!input && !event.shiftKey && (event.key === '1' || event.key === '2')) { event.preventDefault(); setView(event.key === '1' ? 'list' : 'timeline'); }
      else if (!input && view === 'timeline' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
        event.preventDefault(); setOffset((old) => old + (event.key === 'ArrowLeft' ? -1 : 1)); }
      else if (!input && event.shiftKey && event.key === 'Enter' && current) { event.preventDefault(); requestComplete(current); }
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, [active, settings, searchOpen, editingWaiting, complete, view, current, openSearch, requestComplete]);
  const { drag, slot, start: startDrag } = useTaskDrag(active && view === 'list', list, (source, target) => {
    const ids = groups.active.map((task) => task.id).filter((id) => id !== source);
    const index = ids.indexOf(target.id); if (index < 0) return;
    ids.splice(index + (target.after ? 1 : 0), 0, source);
    if (ids.every((id, position) => id === groups.active[position]?.id)) return;
    void mutate({ type: 'reorder', ids, draggedId: source }).then((result) => {
      if (!result || ids[0] !== source) return;
      setExpanded(new Set([source])); setCollapsed(new Set(tasks.filter((task) => task.id !== source).map((task) => task.id)));
    });
  });
  const dragTask = drag ? tasks.find((task) => task.id === drag.id) : null;
  const person = (name: string) => { const element = document.getElementById(`tl-person-${name}`); element?.scrollIntoView({ block: 'nearest' });
    element?.classList.add('tl-located'); setTimeout(() => element?.classList.remove('tl-located'), 1600); };
  const card = (task: Task) => <TaskCard key={task.id} task={task} tasks={groups.active} now={now} mutate={mutate}
    dragging={drag?.id === task.id} drop={slot?.id === task.id ? (slot.after ? 'after' : 'before') : undefined}
    expanded={expanded.has(task.id) || (current === task.id && !collapsed.has(task.id))} current={current === task.id}
    onToggle={() => { const open = expanded.has(task.id) || (current === task.id && !collapsed.has(task.id));
      setExpanded((old) => { const next = new Set(old); if (open) next.delete(task.id); else next.add(task.id); return next; });
      setCollapsed((old) => { const next = new Set(old); if (open) next.add(task.id); else next.delete(task.id); return next; });
    }} onWrite={write} onComplete={() => requestComplete(task.id)} onWait={() => setEditingWaiting(task.id)} onPerson={person}
    onDrag={(event) => startDrag(task.id, event)} locateLine={location?.taskId === task.id ? location.lineId : undefined} />;
  const waitingTask = tasks.find((task) => task.id === editingWaiting && task.status === 'active');
  const completedTask = tasks.find((task) => task.id === complete);
  const oldArchive = tasks.find((task) => task.id === archive && task.status === 'done' && !groups.done.some((t) => t.id === task.id));
  return <section ref={root} className="workspace task-list" aria-label="任务清单" data-active={active}>
    <header className="tl-heading"><div><h1>{view === 'list' ? '清单' : '时间轴'}</h1><p>{now.toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })}
      {' · '}浮在上面 {groups.floating.length} · 沉底 {groups.sunk.length}</p></div>
      <div className="tl-heading-actions"><button className="button" onClick={openSearch}>⌕ 搜索任务和记录 <kbd>⌘F</kbd></button>
        <div className="tl-view-switch"><button aria-pressed={view === 'list'} onClick={() => setView('list')}>清单</button>
          <button aria-pressed={view === 'timeline'} onClick={() => setView('timeline')}>时间轴</button></div>
        <button className="button primary" onClick={() => { setCreating(true); setView('list'); }}>＋ 新建任务</button>
        <SettingsButton label="任务清单设置" onClick={() => setSettings(true)} /></div>
    </header>
    {loadError && <p role="alert" className="error-message">{loadError}
      <button className="tl-text-button" onClick={() => void refresh().catch((e: unknown) => setLoadError(String(e)))}>重新加载</button></p>}
    {!loaded && !loadError && <p className="tl-muted">加载任务…</p>}
    {view === 'list' ? <div className="tl-workspace"><section className="tl-list-column">
      <div className="tl-section-heading"><h2>我的清单 <span>{groups.active.length}</span></h2><span>拖动排序 · 久未动的任务逐渐沉底</span></div>
      <div className="tl-list-scroll" ref={list}>
        {creating && <div className="tl-new-task"><Composer placeholder="给这件事起个名字，Enter 创建" label="任务标题" onCancel={() => setCreating(false)}
          onSubmit={async (title) => { const result = await mutate({ type: 'create', title }); if (!result) return false;
            setCreating(false); locate(result.taskId!);
            setTimeout(() => document.querySelector<HTMLTextAreaElement>(`#tl-task-${result.taskId} textarea`)?.focus(), 0); return true; }} /></div>}
        {groups.floating.map(card)}
        {!groups.active.length && loaded && <div className="tl-empty"><span>☷</span><strong>清单是空的</strong><p>在下方随手写一句，或者新建任务</p></div>}
        {groups.sunk.length > 0 && <div className={`tl-sunk ${sunkOpen ? 'open' : ''}`}><button className="tl-sunk-toggle" aria-expanded={sunkOpen}
          onClick={() => setSunkOpen(!sunkOpen)}><span>{sunkOpen ? '⌄' : '›'} 沉底 · {groups.sunk.length}</span><small>最近动过的在上面</small></button>
          {sunkOpen && groups.sunk.map(card)}</div>}
        {oldArchive && <section className="tl-old-archive"><h3>搜索定位 · 历史归档</h3>{card(oldArchive)}</section>}
      </div>
      <section className={`tl-done ${doneOpen ? 'open' : ''}`}><button className="tl-done-handle" aria-expanded={doneOpen}
        onClick={() => { if (!drawerDrag.current?.moved) setDoneOpen(!doneOpen); drawerDrag.current = null; }}
        onPointerDown={(event) => { drawerDrag.current = { y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => { const drag = drawerDrag.current; if (!drag) return;
          if (Math.abs(drag.y - event.clientY) > 25) { drag.moved = true; setDoneOpen(drag.y > event.clientY); } }}
        onPointerCancel={() => { drawerDrag.current = null; }}>
        <span>✓ 已完成</span><span>本周 {groups.done.length} {doneOpen ? '⌄' : '⌃'}</span></button>
        {doneOpen && <div className="tl-done-content">{groups.done.length ? groups.done.map(card) : <p className="tl-muted">本周还没有完成的任务</p>}</div>}
      </section>
    </section><WaitingPanel tasks={tasks} now={now} mutate={mutate} locate={locate} /></div>
      : <Timeline tasks={tasks} now={now} locate={locate} offset={offset} onOffset={setOffset} />}
    {drag && dragTask && <div className="tl-drag-preview" aria-hidden="true"
      style={{ left: Math.max(8, Math.min(drag.x + 16, window.innerWidth - Math.min(drag.width, 440) - 16)),
        top: Math.min(drag.y + 12, window.innerHeight - 100), width: Math.min(drag.width, 440) }}>
      <strong>{dragTask.title}</strong><span>{summary(dragTask, now)}</span></div>}
    <QuickCapture tasks={tasks} notify={notify} onSaved={async (taskId) => { await refresh(); locate(taskId); }} />
    {notice && <div className={`tl-toast ${notice.token ? 'tl-toast-success' : 'tl-toast-error'}`} role={notice.token ? 'status' : 'alert'}>
      <svg className="tl-toast-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />{notice.token ? <path d="m8 12 3 3 5-6" /> : <path d="M12 7v6m0 3v1" />}</svg>
      <span>{notice.message}</span>
      {notice.token && <button onClick={() => void mutate({ type: 'undo', token: notice.token! })}>撤销</button>}
      <button aria-label="关闭提示" onClick={() => setNotice(null)}>×</button></div>}
    {settings && <ModelSettings onClose={() => setSettings(false)} />}
    {searchOpen && <SearchPalette onClose={closeSearch} locate={locate} />}
    {waitingTask && <Modal title={`在等谁 · ${waitingTask.title}`} onCancel={() => setEditingWaiting(null)} className="tl-dialog">
      <div className="tl-waiting-editor">{waiting(waitingTask).map((wait) => <div key={wait.name}><span>{wait.name}</span><button className="tl-text-button"
        onClick={() => void mutate({ type: 'endWaiting', taskId: waitingTask.id, name: wait.name })}>结束等待</button></div>)}</div>
      <Composer placeholder="添加正在等的人" onSubmit={async (name) => !!await mutate({ type: 'addWaiting', taskId: waitingTask.id, name })} />
      <div className="dialog-actions"><button className="button" onClick={() => setEditingWaiting(null)}>完成</button></div>
    </Modal>}
    {completedTask && <Modal title="完成任务" onCancel={() => setComplete(null)} className="tl-dialog">
      <p>还有 {completedTask.lines.filter((l) => l.kind === 'todo' && !l.checkedAt).length} 项待办，仍然完成？</p>
      <div className="dialog-actions"><button className="button" onClick={() => setComplete(null)}>取消</button><button className="button primary" onClick={async () => {
        if (await mutate({ type: 'complete', taskId: completedTask.id })) setComplete(null);
      }}>仍然完成</button></div></Modal>}
  </section>;
}
