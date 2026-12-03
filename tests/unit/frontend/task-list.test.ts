import { describe, expect, it } from 'vitest';
import { addDays, dayNumber, daysAgo, weekStart } from '../../../frontend/src/features/task-list/dates';
import { activity, compress, fade, isSunk, partition, people, recentTask, summary, timeline } from '../../../frontend/src/features/task-list/selectors';
import type { Line, Task } from '../../../frontend/src/features/task-list/types';
import { ABANDONED_AT } from '../../../frontend/src/features/task-list/constants';

const now = new Date(2026, 10, 27, 12);
const at = (days = 0) => addDays(now, -days).toISOString();
const line = (id: string, patch: Partial<Line> = {}): Line => ({ id, taskId: 'a', kind: 'note', text: id, createdAt: at(),
  editedAt: null, checkedAt: null, answer: null, answeredAt: null, ...patch });
const task = (patch: Partial<Task> = {}): Task => ({ id: 'a', title: '任务', status: 'active', position: 0, touchedAt: at(),
  stopLineId: null, waiting: [], createdAt: at(20), doneAt: null, deletedAt: null, lines: [], ...patch });
const wait = (days = 3) => ({ name: '小李', since: at(days), until: null, heardLineId: null });

describe('任务清单派生规则', () => {
  it('按本地日历计算天数与周一边界，跨夏令时仍为一天', () => {
    expect(daysAgo(new Date(2026, 10, 26, 23, 59).toISOString(), new Date(2026, 10, 27, 0, 1))).toBe(1);
    expect(weekStart(now)).toEqual(new Date(2026, 10, 23));
    expect(weekStart(new Date(2026, 10, 29))).toEqual(new Date(2026, 10, 23));
    expect(weekStart(new Date(2026, 10, 30))).toEqual(new Date(2026, 10, 30));
    expect(dayNumber(new Date(2026, 2, 9)) - dayNumber(new Date(2026, 2, 8))).toBe(1);
    expect(daysAgo(at(-1), now)).toBe(0);
  });
  it('自己做的任务在3/5天变淡、7天沉底；等人14天沉底且不变淡', () => {
    for (const [days, expected] of [[2, ''], [3, 'tl-fade-light'], [5, 'tl-fade-heavy']] as const) {
      expect(fade(task({ touchedAt: at(days) }), now)).toBe(expected);
    }
    expect(isSunk(task({ touchedAt: at(6) }), now)).toBe(false);
    expect(isSunk(task({ touchedAt: at(7) }), now)).toBe(true);
    expect(fade(task({ touchedAt: at(30), waiting: [wait()] }), now)).toBe('');
    expect(isSunk(task({ touchedAt: at(13), waiting: [wait()] }), now)).toBe(false);
    expect(isSunk(task({ touchedAt: at(14), waiting: [wait()] }), now)).toBe(true);
  });
  it('派生分区不改手动位置、沉底最近在前、完成区仅本周', () => {
    const tasks = [task({ id: 'old', position: -5, touchedAt: at(10) }), task({ id: 'recent', position: 3, touchedAt: at(7) }),
      task({ id: 'new', position: 2 }), task({ id: 'last-week', status: 'done', doneAt: at(5) }), task({ id: 'done', status: 'done', doneAt: at(4) })];
    const before = structuredClone(tasks); const groups = partition(tasks, now);
    expect(groups.active.map((t) => t.id)).toEqual(['old', 'new', 'recent']);
    expect(groups.sunk.map((t) => t.id)).toEqual(['recent', 'old']);
    expect(groups.done.map((t) => t.id)).toEqual(['done']); expect(tasks).toEqual(before);
  });
  it('放弃任务和待办使用固定时间标记，且不计入本周完成或活动日期', () => {
    const abandonedTask = task({ id: 'abandoned', status: 'done', doneAt: ABANDONED_AT });
    const abandonedTodo = line('abandoned-todo', { kind: 'todo', checkedAt: ABANDONED_AT });
    expect(partition([abandonedTask], now).done).toEqual([]);
    expect(activity(abandonedTodo)).toEqual([at()]);
    expect(timeline(task({ lines: [abandonedTodo] }), new Date(ABANDONED_AT), 1, false)[0]?.count).toBe(0);
    expect(summary(task({ lines: [abandonedTodo, line('next', { kind: 'todo' })] }), now)).toBe('下一步：next');
  });
  it('回音重置无消息天数，完成和已结束等待不进等人面板', () => {
    const items = [task({ waiting: [wait()] }), task({ id: 'b', waiting: [{ ...wait(8), heardLineId: 'reply' }], lines: [line('reply', { createdAt: at(2) })] }),
      task({ id: 'done', status: 'done', waiting: [{ ...wait(), name: '已完成' }] }), task({ waiting: [{ ...wait(), name: '结束', until: at() }] })];
    expect(people(items, now)).toMatchObject([{ name: '小李', days: 2, due: false }]);
    expect(people([items[0]!], now)[0]?.due).toBe(true);
    expect(summary(items[1]!, now)).toBe('上次知道：reply');
  });
  it('内容压缩每行只出现一次，保护未完事项和停留点邻行', () => {
    const lines = Array.from({ length: 10 }, (_, i) => line(String(i), { createdAt: at(10) }));
    lines[1]!.kind = 'todo'; lines[2]!.kind = 'ask'; lines[8]!.kind = 'todo'; lines[8]!.checkedAt = at();
    const blocks = compress(task({ lines, stopLineId: '5' }));
    const ids = blocks.flatMap((b) => b.type === 'line' ? [b.line.id] : b.lines.map((l) => l.id));
    expect(ids).toEqual(lines.map((l) => l.id));
    expect(blocks.filter((b) => b.type === 'line').map((b) => b.line.id)).toEqual(['1', '2', '4', '5', '6']);
  });
  it('时间轴计入当前类型的勾选或回答，隐藏历史类型状态，不重复正文', () => {
    const todo = line('todo', { kind: 'todo', createdAt: at(2), checkedAt: at(), answeredAt: at(1) });
    const note = line('note', { createdAt: at(2), checkedAt: at(), answeredAt: at(1) });
    expect(activity(todo)).toEqual([at(2), at()]); expect(activity(note)).toEqual([at(2)]);
    const buckets = timeline(task({ lines: [todo, note] }), addDays(now, -2), 3, false);
    expect(buckets.map((b) => b.count)).toEqual([2, 0, 1]);
    expect(timeline(task({ lines: [todo] }), addDays(now, -2), 1, true)[0]?.count).toBe(1);
    expect(recentTask([task({ id: 'a', lines: [todo] }), task({ id: 'b', lines: [line('b', { createdAt: at(1) })] })])).toBe('a');
  });
});
