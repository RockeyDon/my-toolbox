import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { InlineEdit } from './InlineEdit';
import { useMenuDismiss } from './useMenuDismiss';
import { Composer } from './Composer';
import { TaskLine } from './TaskLine';
import { age, shortDate } from './dates';
import { ABANDONED_AT } from './constants';
import { compress, fade, stopLine, summary, waiting } from './selectors';
import type { Mutate, Task } from './types';

export function TaskCard({ task, tasks, now, expanded, onToggle, current, mutate, onWrite, onComplete, onWait, onPerson, onDrag, locateLine, dragging, drop }: {
  task: Task; tasks: Task[]; now: Date; expanded: boolean; onToggle: () => void; current: boolean; mutate: Mutate;
  onWrite: (taskId: string, text: string) => Promise<boolean>; onComplete: () => void; onWait: () => void; onPerson: (name: string) => void;
  onDrag: (event: PointerEvent<HTMLButtonElement>) => void; locateLine?: string | null; dragging?: boolean; drop?: 'before' | 'after';
}) {
  const [all, setAll] = useState(false); const [folds, setFolds] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState(false); const [menu, setMenu] = useState(false); const [selected, setSelected] = useState('');
  const menuRoot = useMenuDismiss(menu, () => setMenu(false)); const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (clickTimer.current) clearTimeout(clickTimer.current); }, []);
  const todo = task.lines.filter((line) => line.kind === 'todo'); const checked = todo.filter((line) => line.checkedAt).length;
  const asks = task.lines.filter((line) => line.kind === 'ask' && !line.answeredAt).length;
  const abandoned = task.doneAt === ABANDONED_AT; const readonly = task.status === 'done'; const stop = stopLine(task);
  const lineView = (line: Task['lines'][number]) => <TaskLine key={line.id} line={line} task={task} tasks={tasks} mutate={mutate} stopped={stop === line.id}
    selected={selected === line.id} onSelect={() => setSelected(line.id)} onWait={onWait} />;
  return <article ref={menuRoot} id={`tl-task-${task.id}`}
    className={`tl-card ${abandoned ? 'tl-abandoned-task' : ''} ${current ? 'tl-current' : ''} ${fade(task, now)}
      ${dragging ? 'tl-dragging' : ''} ${drop ? `tl-drop-${drop}` : ''}`} data-task-id={task.id}>
    {current && <span className="tl-now-label">刚才在做</span>}
    <header className="tl-card-header" onContextMenu={(event) => { event.preventDefault(); setMenu(true); }}>
      {!readonly && <IconButton icon="grip" compact className="tl-handle" onPointerDown={onDrag} title="拖动排序" label={`拖动排序 ${task.title}`} />}
      <div className="tl-title-slot">{editing && !readonly ? <InlineEdit initial={task.title} label="编辑任务标题"
        onSave={async (title) => !!await mutate({ type: 'rename', taskId: task.id, title })} onClose={() => setEditing(false)} />
        : <button className="tl-task-title" aria-expanded={expanded} title={readonly ? undefined : '双击编辑标题 · F2 编辑'}
          onClick={(event) => { if (event.detail === 0) { onToggle(); return; }
            if (clickTimer.current) clearTimeout(clickTimer.current); clickTimer.current = setTimeout(onToggle, 250); }}
          onDoubleClick={() => { if (clickTimer.current) clearTimeout(clickTimer.current); if (!readonly) setEditing(true); }}
          onKeyDown={(event) => { if (event.key === 'F2' && !readonly) { event.preventDefault(); setEditing(true); } }}>{task.title}</button>}</div>
      <div className="tl-stats">{todo.length > 0 && <span>待办 {checked}/{todo.length}</span>}{asks > 0 && <span className="tl-question-stat">疑问 {asks}</span>}</div>
      <span className="tl-age">{abandoned ? '已放弃' : readonly ? '已完成' : age(task.touchedAt, now)}</span>
      <IconButton icon="more" compact label={`任务菜单 ${task.title}`} aria-expanded={menu} onClick={() => setMenu(!menu)} />
      <IconButton icon="chevronRight" compact className={expanded ? 'is-expanded' : ''} label={`${expanded ? '收起' : '展开'} ${task.title}`}
        aria-expanded={expanded} onClick={onToggle} />
    </header>
    {menu && <div className="tl-task-actions">
      {!readonly && <>
        <button className="tl-text-button" onClick={() => { onWait(); setMenu(false); }}>编辑在等谁</button>
        <button className="tl-text-button" onClick={() => { onComplete(); setMenu(false); }}>完成任务</button>
        <button className="tl-text-button tl-danger" onClick={() => { void mutate({ type: 'abandonTask', taskId: task.id }); setMenu(false); }}>放弃任务</button>
      </>}
      {readonly && <button className="tl-text-button" onClick={() => void mutate({ type: 'restore', taskId: task.id })}>恢复任务</button>}
      <button className="tl-text-button tl-danger" onClick={() => void mutate({ type: 'delete', taskId: task.id })}>删除任务</button>
    </div>}
    {!expanded && <button className="tl-summary" onClick={onToggle}>{summary(task, now)}</button>}
    {expanded && <div className="tl-card-body">
      {readonly && <p className="tl-readonly">{abandoned ? '已放弃' : `已完成于 ${shortDate(task.doneAt!)}`} · 内容只读</p>}
      {(all ? task.lines.map((line) => ({ type: 'line' as const, line })) : compress(task)).map((block, index) => {
        if (block.type === 'line') return lineView(block.line);
        const key = `${block.id}-${index}`; const open = folds.has(key) || block.lines.some((line) => line.id === locateLine);
        return <div key={key} className="tl-fold"><button className="tl-fold-toggle" aria-expanded={open} onClick={() => setFolds((value) => {
          const next = new Set(value); if (next.has(key)) next.delete(key); else next.add(key); return next;
        })}><Icon name="chevronRight" className={open ? 'is-expanded' : ''} /> {block.label} · {shortDate(block.lines[0]!.createdAt)} · {block.lines.length} 行</button>
          {open && block.lines.map(lineView)}</div>;
      })}
      {task.lines.length > 0 && <button className="tl-text-button tl-expand-all" onClick={() => setAll(!all)}>{all ? '压缩显示' : '全部展开'}</button>}
      {!readonly && <Composer placeholder="写一句，Enter 保存 · Shift+Enter 换行" label={`写入 ${task.title}`} onSubmit={(text) => onWrite(task.id, text)} />}
      <footer className="tl-card-footer"><div className="tl-wait-tags">{waiting(task).map((wait) => <button key={wait.name} className="tl-wait-tag"
        onClick={() => onPerson(wait.name)}>等 {wait.name}</button>)}</div>
        {!readonly && <><button className="tl-text-button" onClick={onWait}>在等谁</button>
          <button className="tl-text-button" onClick={onComplete}><Icon name="check" /> 完成</button></>}
        {readonly && <button className="tl-text-button" onClick={() => void mutate({ type: 'restore', taskId: task.id })}>恢复任务</button>}
      </footer>
    </div>}
  </article>;
}
