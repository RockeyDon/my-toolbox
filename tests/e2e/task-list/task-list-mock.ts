import type { Action, Capture, Line, Mutation, Task } from '../../../frontend/src/features/task-list/types';
export function installTaskMock() {
  const browser = window as unknown as { isTauri: boolean; __TAURI_INTERNALS__: Record<string, unknown>;
    taskMock: { tasks: Task[]; calls: string[]; failRecognition: boolean; deferRecognition: boolean; release: (() => void) | null; failLoad: boolean } };
  const now = new Date().toISOString(); let serial = 0;
  const makeLine = (taskId: string, text: string, kind: Line['kind'] = 'note'): Line => ({ id: `line-${++serial}`, taskId, text, kind,
    createdAt: now, editedAt: null, checkedAt: null, answer: null, answeredAt: null });
  const makeTask = (id: string, title: string, position: number): Task => ({ id, title, position, status: 'active', createdAt: now,
    touchedAt: now, stopLineId: null, waiting: [], doneAt: null, deletedAt: null, lines: [] });
  const first = makeTask('a', '发布工具箱', 0); first.lines.push(makeLine('a', '验证安装包', 'todo'));
  const second = makeTask('b', '整理文档', 1); second.lines.push(makeLine('b', '接口记录'));
  const old = makeTask('old', '历史归档', 2); old.status = 'done';
  old.doneAt = new Date(Date.now() - 30 * 86400000).toISOString();
  old.lines.push(makeLine('old', '旧版接口结论 [v1]'));
  const mock: typeof browser.taskMock = browser.taskMock = { tasks: [first, second, old], calls: [],
    failRecognition: false, deferRecognition: false, release: null, failLoad: false };
  let undo: Task[] = []; let capture: Capture | null = null;
  const result = (taskId: string | null = null, lineId: string | null = null, token: string | null = null): Mutation =>
    ({ tasks: structuredClone(mock.tasks.filter((t) => !t.deletedAt)), taskId, lineId, token });
  browser.isTauri = true;
  browser.__TAURI_INTERNALS__ = { invoke: async (command: string, args: Record<string, unknown> = {}) => {
      if (command === 'theme_load') return { version: 1, mode: 'light' };
      if (command === 'theme_save') return args.config;
    mock.calls.push(command);
    if (command === 'tl_load') { if (mock.failLoad) throw '加载失败'; return result().tasks; }
    if (command === 'tl_load_config') return { version: 1,
      modelProfile: { baseUrl: 'https://model.test/v1', apiKey: 'test-key', model: 'test-model', mode: 'chatCompletions' } };
    if (command === 'tl_save_config') return args.config;
    if (command === 'tl_mutate') {
      const action = args.action as Action;
      if (action.type === 'create') {
        const task = makeTask(`task-${++serial}`, action.title, Math.min(...mock.tasks.map((t) => t.position)) - 1);
        mock.tasks.push(task); return result(task.id);
      }
      if (action.type === 'undo') { mock.tasks = undo; return result(); }
      if (action.type === 'reorder') { action.ids.forEach((id, i) => { mock.tasks.find((t) => t.id === id)!.position = i; }); return result(); }
      const task = 'taskId' in action ? mock.tasks.find((t) => t.id === action.taskId) : mock.tasks.find((t) => t.lines.some((l) => l.id === action.lineId));
      if (!task) throw '任务不存在';
      const line = 'lineId' in action ? task.lines.find((l) => l.id === action.lineId) : undefined;
      switch (action.type) {
        case 'addLine': { const line = makeLine(task.id, action.text); task.lines.push(line); return result(task.id, line.id); }
        case 'rename': task.title = action.title; break;
        case 'editLine': line!.text = action.text; line!.editedAt = now; break;
        case 'changeKind': line!.kind = action.kind; break;
        case 'check': line!.checkedAt = action.checked ? now : null; break;
        case 'abandonLine': line!.checkedAt = '0001-01-01T00:00:00.000Z'; break;
        case 'restoreLine': line!.checkedAt = null; break;
        case 'answer': line!.answer = action.answer; line!.answeredAt = now; break;
        case 'moveLine': { const target = mock.tasks.find((t) => t.id === action.targetId)!;
          task.lines = task.lines.filter((l) => l.id !== action.lineId); line!.taskId = target.id; target.lines.push(line!); break; }
        case 'deleteLine': task.lines = task.lines.filter((l) => l.id !== action.lineId); break;
        case 'stop': task.stopLineId = action.lineId; break;
        case 'addWaiting': task.waiting.push({ name: action.name, since: now, until: null, heardLineId: null }); break;
        case 'endWaiting': task.waiting.filter((w) => w.name === action.name).forEach((w) => { w.until = now; }); break;
        case 'reply': { const line = makeLine(task.id, action.text); task.lines.push(line);
          task.waiting.filter((w) => w.name === action.name && !w.until).forEach((w) => { w.heardLineId = line.id; }); break; }
        case 'complete': case 'abandonTask': case 'delete': undo = structuredClone(mock.tasks);
          if (action.type === 'complete' || action.type === 'abandonTask') {
            task.status = 'done'; task.doneAt = action.type === 'abandonTask' ? '0001-01-01T00:00:00.000Z' : now;
          } else task.deletedAt = now;
          return result(task.id, null, 'undo-token');
        case 'restore': task.status = 'active'; task.doneAt = null; break;
        default: throw '未实现操作';
      }
      return result(task.id);
    }
    if (command === 'tl_recognize_line') {
      if (mock.failRecognition) throw '模型返回非法 JSON';
      const line = mock.tasks.flatMap((t) => t.lines).find((l) => l.id === args.lineId)!; const original = structuredClone(line);
      if (mock.deferRecognition) await new Promise<void>((resolve) => { mock.release = resolve; });
      if (line.editedAt !== original.editedAt || line.text !== original.text) return null;
      line.kind = 'todo'; return result(line.taskId, line.id);
    }
    if (command === 'tl_recognize_capture') {
      if (mock.failRecognition) throw '模型不可用';
      capture = { token: 'capture-token', result: { task: { id: 'b' }, lines: [{ kind: 'note', text: args.text as string }], waiting: [] } };
      return structuredClone(capture);
    }
    if (command === 'tl_confirm_capture') {
      if (!capture) throw '预览已失效';
      const target = args.target as { id?: string; new_title?: string };
      let task = mock.tasks.find((t) => t.id === target.id);
      if (!task) { task = makeTask(`task-${++serial}`, target.new_title!, -2); mock.tasks.push(task); }
      task.lines.push(...capture.result.lines.map((l) => makeLine(task.id, l.text, l.kind))); capture = null; return result(task.id);
    }
    if (command === 'tl_cancel_capture') { capture = null; return null; }
    if (command === 'tl_search') {
      const query = String(args.query).toLowerCase().trim(); if (!query) return [];
      return mock.tasks.filter((t) => !t.deletedAt).flatMap((task) => task.lines.filter((line) => line.text.toLowerCase().includes(query))
        .map((line) => ({ taskId: task.id, lineId: line.id, title: task.title, status: task.status, text: line.text, at: line.createdAt })));
    }
    throw `未实现命令：${command}`;
  }, convertFileSrc: (path: string) => path };
}
