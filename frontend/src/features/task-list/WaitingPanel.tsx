import { useState } from 'react';
import { Select } from '../../components/Select';
import { Composer } from './Composer';
import { people } from './selectors';
import type { Mutate, Task } from './types';
export function WaitingPanel({ tasks, now, mutate, locate }: { tasks: Task[]; now: Date; mutate: Mutate; locate: (taskId: string) => void }) {
  const persons = people(tasks, now); const [reply, setReply] = useState<string | null>(null); const [target, setTarget] = useState('');
  return <aside className="tl-waiting"><div className="tl-section-heading"><h2>在等谁</h2><span>{persons.length} 人</span></div>
    {!persons.length && <p className="tl-muted">没有在等的人</p>}
    {([true, false] as const).map((due) => <div key={String(due)}>
      {persons.some((p) => p.due === due) && <h3 className={due ? 'tl-due-heading' : ''}>{due ? '该去问了' : '最近有消息'}</h3>}
      {persons.filter((p) => p.due === due).map((person) => <article className={`tl-person ${due ? 'tl-due' : ''}`} key={person.name} id={`tl-person-${person.name}`}>
        <header><span className="tl-avatar">{person.name.slice(0, 1)}</span><strong>{person.name}</strong><span>{person.days ? `${person.days} 天没消息` : '今天'}</span></header>
        {person.tasks.map(({ task }) => <button className="tl-person-task" key={task.id} onClick={() => locate(task.id)}>{task.title}</button>)}
        {reply === person.name ? <>
          {person.tasks.length > 1 && <Select label="回音所属任务" value={target} options={person.tasks.map(({ task }) => ({ value: task.id, label: task.title }))}
            onChange={setTarget} />}
          <Composer placeholder={`记下 ${person.name} 的回音`} onCancel={() => setReply(null)} onSubmit={async (text) => {
            const ok = !!await mutate({ type: 'reply', taskId: target, name: person.name, text }); if (ok) setReply(null); return ok;
          }} />
        </> : <button className="button tl-small" onClick={() => { setTarget(person.tasks[0]!.task.id); setReply(person.name); }}>记回音</button>}
      </article>)}
    </div>)}
  </aside>;
}
