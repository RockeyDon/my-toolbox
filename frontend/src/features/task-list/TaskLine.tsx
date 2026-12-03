import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/IconButton';
import { useEffect, useState } from 'react';
import { Select } from '../../components/Select';
import { InlineEdit } from './InlineEdit';
import { useMenuDismiss } from './useMenuDismiss';
import { Composer } from './Composer';
import { shortDate } from './dates';
import { ABANDONED_AT } from './constants';
import type { Kind, Line, Mutate, Task } from './types';
const labels: Record<Kind, string> = { todo: '待办', note: '记录', ask: '疑问' };
export function TaskLine({ line, task, tasks, mutate, stopped, onWait, selected, onSelect }: {
  line: Line; task: Task; tasks: Task[]; mutate: Mutate; stopped: boolean; onWait: () => void; selected: boolean; onSelect: () => void;
}) {
  const [menu, setMenu] = useState(false); const [mode, setMode] = useState<'edit' | 'answer' | 'move' | null>(null);
  const [full, setFull] = useState(false); const [target, setTarget] = useState('');
  const menuRoot = useMenuDismiss<HTMLDivElement>(menu, () => setMenu(false));
  const readOnly = task.status === 'done';
  const abandoned = line.kind === 'todo' && line.checkedAt === ABANDONED_AT;
  const checked = line.kind === 'todo' && !!line.checkedAt;
  const answered = line.kind === 'ask' && !!line.answeredAt;
  const targets = tasks.filter((t) => t.status === 'active' && t.id !== task.id);
  useEffect(() => {
    if (!selected || readOnly) return;
    const key = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || !['Digit1', 'Digit2', 'Digit3'].includes(event.code)) return;
      if ((event.target as HTMLElement).closest('input,textarea,dialog,[contenteditable=true]')) return;
      if (!(event.target as HTMLElement).closest('.task-list:not([hidden])')) return;
      event.preventDefault(); void mutate({ type: 'changeKind', lineId: line.id, kind: ({ Digit1: 'todo', Digit2: 'note', Digit3: 'ask' } as const)[event.code as 'Digit1'] });
    };
    document.addEventListener('keydown', key); return () => document.removeEventListener('keydown', key);
  }, [selected, readOnly, line.id, mutate]);
  const iconClick = () => {
    if (abandoned) return;
    if (line.kind === 'note') { setFull(!full); return; }
    if (readOnly) return;
    if (line.kind === 'todo') void mutate({ type: 'check', lineId: line.id, checked: !line.checkedAt });
    else setMode(mode === 'answer' ? null : 'answer');
  };
  const action = async (kind: Kind) => { if (await mutate({ type: 'changeKind', lineId: line.id, kind })) setMenu(false); };
  return <div ref={menuRoot} className={`tl-line-wrap ${selected ? 'tl-line-selected' : ''}`} id={`tl-line-${line.id}`}>
    <div className={`tl-line tl-${line.kind} ${checked || answered ? 'tl-line-closed' : ''} ${abandoned ? 'tl-line-abandoned' : ''}`} tabIndex={0} onFocus={onSelect}
      onContextMenu={(event) => { if (!readOnly) { event.preventDefault(); setMenu(true); onSelect(); } }}>
      <button className={`tl-marker ${checked ? 'checked' : ''}`} onClick={iconClick} disabled={abandoned || (readOnly && line.kind !== 'note')}
        role={line.kind === 'todo' ? 'checkbox' : undefined} aria-checked={line.kind === 'todo' ? checked : undefined}
        aria-label={line.kind === 'todo' ? `${checked ? '取消' : ''}勾选 ${line.text}` : line.kind === 'ask' ? `回答 ${line.text}` : '展开记录'}>
        <Icon name={checked || answered ? 'check' : line.kind} />
      </button>
      <div className="tl-line-text" tabIndex={readOnly ? undefined : 0} title={readOnly ? undefined : '双击编辑 · F2 编辑'}
        onKeyDown={(event) => { if (event.key === 'F2' && !readOnly) { event.preventDefault(); setMode('edit'); } }}
        onDoubleClick={() => { if (!readOnly) setMode('edit'); }}>
        {mode === 'edit' && !readOnly ? <InlineEdit initial={line.text} label="编辑任务内容" multiline
          onSave={async (text) => !!await mutate({ type: 'editLine', lineId: line.id, text })} onClose={() => setMode(null)} /> : <>
        <span className={`${checked ? 'tl-strike' : ''} ${abandoned ? 'tl-abandoned' : ''}`}>{full ? line.text : line.text.split('\n')[0]}</span>
        {line.text.includes('\n') && <button className="tl-text-button tl-line-count" onClick={() => setFull(!full)}>{full ? '收起' : `${line.text.split('\n').length} 行`}</button>}
        {answered && <span className="tl-answer"> → {line.answer}</span>}{stopped && <span className="tl-here">停在这</span>}</>}
      </div><time className="tl-date">{shortDate(line.createdAt)}</time>
      {!readOnly && <IconButton icon="more" compact className="tl-line-menu" label={`行菜单 ${line.text}`} aria-expanded={menu}
        onClick={() => { setMenu(!menu); onSelect(); }} />}
    </div>
    {menu && !readOnly && <div className="tl-line-actions" role="group" aria-label="行操作">
      {(['todo', 'note', 'ask'] as const).map((kind) => <button key={kind} className="tl-text-button" onClick={() => void action(kind)}>改为{labels[kind]}</button>)}
      <button className="tl-text-button" onClick={() => { void mutate({ type: 'stop', taskId: task.id, lineId: stopped ? null : line.id }); setMenu(false); }}>
        {stopped && task.stopLineId ? '自动跟随最新行' : '标记停在这'}</button>
      <button className="tl-text-button" onClick={() => { onWait(); setMenu(false); }}>设置在等谁…</button>
      <button className="tl-text-button" onClick={() => { setTarget(targets[0]?.id ?? ''); setMode('move'); setMenu(false); }}>移到其他任务…</button>
      {line.kind === 'todo' && (abandoned
        ? <button className="tl-text-button" onClick={() => { void mutate({ type: 'restoreLine', lineId: line.id }); setMenu(false); }}>恢复这一行</button>
        : !line.checkedAt && <button className="tl-text-button tl-danger"
          onClick={() => { void mutate({ type: 'abandonLine', lineId: line.id }); setMenu(false); }}>放弃这一行</button>)}
      <button className="tl-text-button tl-danger" onClick={() => void mutate({ type: 'deleteLine', lineId: line.id })}>删除这一行</button>
    </div>}
    {mode === 'answer' && !readOnly && <Composer initial={line.answer ?? ''} placeholder="写下结论，Enter 保存" onCancel={() => setMode(null)}
      onSubmit={async (answer) => { const ok = !!await mutate({ type: 'answer', lineId: line.id, answer }); if (ok) setMode(null); return ok; }} />}
    {mode === 'move' && !readOnly && <div className="tl-inline-form"><Select label="目标任务" value={target} options={targets.map((t) => ({ value: t.id, label: t.title }))}
      onChange={setTarget} /><button className="button" disabled={!target} onClick={async () => {
        if (await mutate({ type: 'moveLine', lineId: line.id, targetId: target })) setMode(null);
      }}>移动</button><button className="tl-text-button" onClick={() => setMode(null)}>取消</button></div>}
  </div>;
}
