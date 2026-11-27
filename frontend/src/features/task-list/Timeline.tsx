import { useState } from 'react';
import { addDays, dayNumber, shortDate, weekStart } from './dates';
import { partition, timeline, activity, recentTask } from './selectors';
import type { Kind, Task } from './types';
function ActivityIcon({ kind, closed }: { kind: Kind; closed: boolean }) {
  return <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {closed ? <path d="m4 8 3 3 5-6" /> : kind === 'todo' ? <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
      : kind === 'ask' ? <path d="M5.5 5.5a2.5 2.5 0 0 1 5 .2c0 1.8-2.5 1.8-2.5 3.3M8 12h.01" /> : <path d="M4 5h8M4 8h8M4 11h6" />}
  </svg>;
}
export function Timeline({ tasks, now, locate, offset, onOffset }: {
  tasks: Task[]; now: Date; locate: (taskId: string, lineId: string | null) => void; offset: number; onOffset: (offset: number) => void;
}) {
  const [weekly, setWeekly] = useState(false); const [hover, setHover] = useState<{ task: Task; index: number } | null>(null);
  const count = weekly ? 13 : 21; const step = weekly ? 7 : 1;
  const start = addDays(weekly ? weekStart(now) : now, -(count - 1) * step + offset * count * step); start.setHours(0, 0, 0, 0);
  const end = addDays(start, count * step); const groups = partition(tasks, now); const current = recentTask(tasks);
  const rows = [...groups.floating, ...groups.sunk, ...groups.done];
  const dates = Array.from({ length: count }, (_, i) => addDays(start, i * step));
  const position = (at: string | Date) => (Math.floor((dayNumber(at) - dayNumber(start)) / step) + 0.5) / count * 100;
  const segment = (from: string | Date, until: string | Date) => {
    const left = Math.max(0, position(from)); const right = Math.min(100, position(until));
    return right > left ? { left: `${left}%`, width: `${right - left}%` } : null;
  };
  return <section className="tl-timeline"><div className="tl-timeline-toolbar"><strong>{shortDate(start)} – {shortDate(addDays(end, -1))}</strong>
    <button className="button" onClick={() => onOffset(offset - 1)} aria-label="上一时间范围">←</button>
    <button className="button" onClick={() => onOffset(0)}>今天</button><button className="button" onClick={() => onOffset(offset + 1)} aria-label="下一时间范围">→</button>
    <button className={`button ${!weekly ? 'primary' : ''}`} onClick={() => { setWeekly(false); onOffset(0); }}>近 3 周</button>
    <button className={`button ${weekly ? 'primary' : ''}`} onClick={() => { setWeekly(true); onOffset(0); }}>近 3 月</button></div>
    <div className="tl-timeline-scroll"><div className="tl-timeline-grid"
      style={{ minWidth: `${222 + count * 40}px`, gridTemplateColumns: `220px repeat(${count}, minmax(40px, 1fr))` }}>
      <div className="tl-timeline-head">任务 · 最近一次动静</div>{dates.map((date, index) => <div key={date.toISOString()}
        className={`tl-timeline-date ${Math.floor((dayNumber(now) - dayNumber(date)) / step) === 0 ? 'today' : ''}
          ${!weekly && [0, 6].includes(date.getDay()) ? 'weekend' : ''}`}>
        {(index === 0 || date.getDate() === 1) && <em>{date.getFullYear()}年{date.getMonth() + 1}月</em>}
        <span>{weekly ? shortDate(date) : date.getDate()}</span><small>{weekly ? '周' : '日一二三四五六'[date.getDay()]}</small></div>)}
      {rows.map((task) => {
        const buckets = timeline(task, start, count, weekly);
        const allDays = [...new Set(task.lines.flatMap(activity).map(dayNumber))].sort((a, b) => a - b);
        const times = task.lines.flatMap(activity).sort(); const last = times.at(-1) ?? task.createdAt;
        const state = task.status === 'done' ? 'done' : groups.sunk.includes(task) ? 'sunk' : task.id === current ? 'current' : '';
        const base = segment(task.createdAt, task.doneAt ?? now); const today = position(now);
        return <div className={`tl-timeline-row ${state}`} key={task.id}>
          <button className="tl-timeline-name" onClick={() => locate(task.id, null)}><strong>{task.title}</strong>
            <small>{task.status === 'done' ? '已完成 · ' : state === 'sunk' ? '沉底 · ' : state === 'current' ? '刚才在做 · ' : ''}
              {shortDate(last)} 最近动过</small></button>
          <div className="tl-timeline-track" style={{ gridTemplateColumns: `repeat(${count}, minmax(40px, 1fr))` }}>
            {base && <span className="tl-track tl-track-idle" style={base} />}
            {allDays.slice(0, -1).map((day, index) => {
              const next = allDays[index + 1]!; if (next - day > 2) return null;
              const line = segment(addDays(start, day - dayNumber(start)), addDays(start, next - dayNumber(start)));
              return line && <span key={day} className="tl-track tl-track-solid" style={line} />;
            })}
            {task.waiting.map((wait, index) => {
              const line = segment(wait.since, wait.until ?? now); if (!line) return null;
              const heard = task.lines.find((item) => item.id === wait.heardLineId);
              return <span key={index} className="tl-track tl-track-wait" style={line}
                title={`等 ${wait.name} · ${shortDate(wait.since)} 起${heard ? ` · 上次知道：${heard.text}` : ''}`}>
                <span className="tl-wait-label">等 {wait.name}{heard ? ` · ${heard.text.split('\n')[0]}` : ''}</span></span>;
            })}
            {today >= 0 && today <= 100 && <span className="tl-today-line" style={{ left: `${today}%` }} />}
          {buckets.map((bucket, index) => {
            const from = dayNumber(bucket.start); const until = dayNumber(bucket.end);
            const latest = bucket.lines.find((line) => activity(line).includes(bucket.latest));
            const finished = !!task.doneAt && dayNumber(task.doneAt) >= from && dayNumber(task.doneAt) < until;
            const closed = finished || !!(latest?.checkedAt && dayNumber(latest.checkedAt) >= from && dayNumber(latest.checkedAt) < until)
              || !!(latest?.answeredAt && dayNumber(latest.answeredAt) >= from && dayNumber(latest.answeredAt) < until);
            return <div key={bucket.start.toISOString()} className={`tl-timeline-cell ${!weekly && [0, 6].includes(bucket.start.getDay()) ? 'weekend' : ''}`}
              onMouseEnter={() => setHover({ task, index })} onMouseLeave={() => setHover(null)}>
              {(bucket.count > 0 || finished) && <button className={`tl-activity tl-${latest?.kind ?? 'note'} ${closed ? 'closed' : ''} ${finished ? 'finished' : ''}`}
                aria-label={`${task.title} ${shortDate(bucket.start)} ${bucket.count} 行`}
                onFocus={() => setHover({ task, index })} onBlur={() => setHover(null)} onClick={() => locate(task.id, bucket.lines[0]?.id ?? null)}>
                <ActivityIcon kind={latest?.kind ?? 'note'} closed={closed} />{bucket.count > 1 && <sup>{bucket.count}</sup>}
              </button>}
              {hover?.task.id === task.id && hover.index === index && bucket.count > 0 && <div className="tl-timeline-tip"><strong>{task.title} · {shortDate(bucket.start)}</strong>
                {bucket.lines.map((line) => <p key={line.id}>{line.text}
                  {line.kind === 'todo' && line.checkedAt && dayNumber(line.checkedAt) >= from && dayNumber(line.checkedAt) < until ? ' · 已勾选' : ''}
                  {line.kind === 'ask' && line.answeredAt && dayNumber(line.answeredAt) >= from && dayNumber(line.answeredAt) < until ? ` → ${line.answer}` : ''}</p>)}</div>}
            </div>;
          })}</div></div>;
      })}
    </div>{!rows.length && <p className="tl-muted">还没有任务活动</p>}</div>
  </section>;
}
