import type { Line, Task, Waiting } from './types';
import { addDays, dayNumber, daysAgo, weekStart } from './dates';
import { ABANDONED_AT, thresholds } from './constants';
export const waiting = (task: Task) => task.waiting.filter((item) => item.until === null);
export const isSunk = (task: Task, now: Date) =>
  task.status === 'active' && daysAgo(task.touchedAt, now) >= (waiting(task).length ? thresholds.sink.waiting : thresholds.sink.mine);
export function fade(task: Task, now: Date): string {
  if (waiting(task).length) return '';
  const days = daysAgo(task.touchedAt, now); return days >= thresholds.fade.heavy ? 'tl-fade-heavy' : days >= thresholds.fade.light ? 'tl-fade-light' : '';
}
export const manualOrder = (a: Task, b: Task) => a.position - b.position || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
export function partition(tasks: Task[], now: Date) {
  const active = tasks.filter((task) => task.status === 'active').sort(manualOrder);
  return {
    active, floating: active.filter((task) => !isSunk(task, now)),
    sunk: active.filter((task) => isSunk(task, now)).sort((a, b) => b.touchedAt.localeCompare(a.touchedAt) || manualOrder(a, b)),
    done: tasks.filter((task) => task.status === 'done' && task.doneAt && task.doneAt !== ABANDONED_AT
      && new Date(task.doneAt) >= weekStart(now)).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!)),
  };
}
export function activity(line: Line): string[] {
  return [line.createdAt, ...(line.kind === 'todo' && line.checkedAt && line.checkedAt !== ABANDONED_AT ? [line.checkedAt] : []),
    ...(line.kind === 'ask' && line.answeredAt ? [line.answeredAt] : [])];
}
export function recentTask(tasks: Task[]): string | undefined {
  return tasks.filter((task) => task.status === 'active' && task.lines.length).map((task) => ({ id: task.id, at: task.lines.flatMap(activity).sort().at(-1)! }))
    .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))[0]?.id;
}
export function stopLine(task: Task): string | undefined { return task.stopLineId ?? task.lines.at(-1)?.id; }
export function summary(task: Task, now: Date): string {
  const waits = waiting(task);
  if (waits.length) {
    const heard = waits.map((wait) => task.lines.find((line) => line.id === wait.heardLineId)).filter((line): line is Line => !!line)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return heard ? `上次知道：${heard.text.split('\n')[0]}` : `等了 ${Math.max(...waits.map((w) => daysAgo(w.since, now)))} 天`;
  }
  const next = task.lines.find((line) => line.kind === 'todo' && !line.checkedAt);
  if (next) return `下一步：${next.text.split('\n')[0]}`;
  const answer = task.lines.filter((line) => line.kind === 'ask' && line.answeredAt).sort((a, b) => b.answeredAt!.localeCompare(a.answeredAt!))[0];
  if (answer) return `结论：${answer.answer}`;
  const note = task.lines.filter((line) => line.kind === 'note').at(-1);
  return note ? `记录：${note.text.split('\n')[0]}` : '写一句，接着做';
}
export interface Person { name: string; at: string; days: number; due: boolean; tasks: { task: Task; wait: Waiting }[] }
export function people(tasks: Task[], now: Date): Person[] {
  const groups = new Map<string, Person>();
  for (const task of tasks.filter((t) => t.status === 'active')) for (const wait of waiting(task)) {
    const line = task.lines.find((l) => l.id === wait.heardLineId);
    const at = line && line.createdAt > wait.since ? line.createdAt : wait.since;
    const person = groups.get(wait.name) ?? { name: wait.name, at, days: 0, due: false, tasks: [] };
    if (at > person.at) person.at = at;
    person.tasks.push({ task, wait }); groups.set(wait.name, person);
  }
  return [...groups.values()].map((p) => ({ ...p, days: daysAgo(p.at, now), due: daysAgo(p.at, now) >= thresholds.waitingDue }))
    .sort((a, b) => Number(b.due) - Number(a.due) || b.days - a.days || a.name.localeCompare(b.name));
}
export type Block = { type: 'line'; line: Line } | { type: 'fold'; id: string; label: string; lines: Line[] };
export function compress(task: Task): Block[] {
  const stop = task.lines.findIndex((line) => line.id === stopLine(task));
  const blocks: Block[] = [];
  task.lines.forEach((line, index) => {
    const protect = Math.abs(index - stop) <= 1 || (line.kind === 'todo' && !line.checkedAt) || (line.kind === 'ask' && !line.answeredAt);
    if (protect || (line.kind === 'ask' && line.answeredAt)) { blocks.push({ type: 'line', line }); return; }
    const id = line.kind === 'todo' && line.checkedAt === ABANDONED_AT ? 'abandoned'
      : line.kind === 'todo' && line.checkedAt ? 'checked' : `old-${dayNumber(line.createdAt)}`;
    const last = blocks.at(-1);
    if (last?.type === 'fold' && last.id === id) last.lines.push(line);
    else blocks.push({ type: 'fold', id, label: id === 'checked' ? '已完成' : id === 'abandoned' ? '已放弃' : '更早', lines: [line] });
  });
  return blocks;
}
export interface Bucket { start: Date; end: Date; lines: Line[]; latest: string; count: number }
export function timeline(task: Task, start: Date, count: number, weekly: boolean): Bucket[] {
  return Array.from({ length: count }, (_, index) => {
    const from = addDays(start, index * (weekly ? 7 : 1)); const end = addDays(from, weekly ? 7 : 1);
    const lines = task.lines.filter((line) => activity(line).some((at) => dayNumber(at) >= dayNumber(from) && dayNumber(at) < dayNumber(end)));
    const times = lines.flatMap(activity).filter((at) => dayNumber(at) >= dayNumber(from) && dayNumber(at) < dayNumber(end)).sort();
    return { start: from, end, lines, latest: times.at(-1) ?? '', count: lines.length };
  });
}
