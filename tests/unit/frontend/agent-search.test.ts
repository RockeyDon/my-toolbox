import { describe, expect, it } from 'vitest';
import { append, deleteMessages, emptyConversation, exportMarkdown, history, path, readingSummary, receive, switchBranch }
  from '../../../frontend/src/features/agent-search/conversation';
import type { Conversation, PageRecord, Trace } from '../../../frontend/src/features/agent-search/types';

function answer(tree: Conversation, text: string, parentId?: string) {
  const result = append(tree, text, parentId);
  return receive(receive(result.tree, result.assistantId, { type: 'delta', text: `回答：${text}` }), result.assistantId, { type: 'done' });
}

it('导出原生读取、降级记录和最终地址，并保留旧记录兼容性', () => {
  const page: PageRecord = { url: 'https://example.com/docs', title: '文档', queries: [], status: '读取成功', purpose: '回答取材', official: true,
    excerpt: '正文', sourceId: 1, readMethod: 'native_path', finalUrl: 'https://example.com/docs.md', readAttempts: [
      { method: 'native_accept', url: 'https://example.com/docs', finalUrl: 'https://example.com/docs', statusCode: 200,
        elapsedMs: 30, error: '返回 HTML | 非正文' },
      { method: 'native_path', url: 'https://example.com/docs.md', finalUrl: 'https://example.com/docs.md', statusCode: 200, elapsedMs: 20, error: null },
    ] };
  const result = append(emptyConversation(), '读取文档');
  const trace: Trace = { startedAt: null, requestId: null, model: null, protocol: null, diagnostics: [], search: true,
    entity: null, queries: [], pages: [page], stages: [], official: '', historyCount: 0 };
  const exported = exportMarkdown(receive(result.tree, result.assistantId, { type: 'trace', trace }));
  expect(exported).toContain('读取结果：原生读取成功');
  expect(exported).toContain('最终地址：https://example.com/docs.md');
  expect(exported).toContain('Markdown 路径');
  expect(exported).toContain('HTTP 200');
  expect(exported).toContain('返回 HTML \\| 非正文');
  page.readMethod = 'deepseek';
  page.readAttempts!.push({ method: 'deepseek', url: page.url, finalUrl: null, statusCode: null, elapsedMs: 100, error: null });
  expect(readingSummary(page)).toBe('原生失败后 DeepSeek 成功');
  page.readMethod = null;
  page.readAttempts![2]!.error = 'fetch unavailable';
  expect(readingSummary(page)).toBe('原生与 DeepSeek 均失败');
  delete page.readAttempts;
  delete page.readMethod;
  delete page.finalUrl;
  expect(readingSummary(page)).toBe('');
  expect(exportMarkdown(receive(result.tree, result.assistantId, { type: 'trace', trace }))).not.toContain('网页读取记录');
});
describe('智能搜索对话树', () => {
  it('发送当前路径的历史，修改不覆盖旧分支，首轮也可切换', () => {
    const original = answer(answer(emptyConversation(), '第一问'), '第二问');
    const originalPath = path(original);
    expect(history(original)).toHaveLength(4);
    expect(history(original, originalPath[2]!.id)).toHaveLength(2);
    const edited = answer(original, '第二问修改', originalPath[2]!.parentId);
    expect(path(edited).map((node) => node.text)).toEqual(['第一问', '回答：第一问', '第二问修改', '回答：第二问修改']);
    const restored = switchBranch(edited, originalPath[2]!.parentId, originalPath[2]!.id);
    expect(path(restored).map((node) => node.id)).toEqual(originalPath.map((node) => node.id));
    const rootBranch = answer(restored, '新的第一问', '');
    expect(path(rootBranch).map((node) => node.text)).toEqual(['新的第一问', '回答：新的第一问']);
    expect(path(switchBranch(rootBranch, '', originalPath[0]!.id)).map((node) => node.id)).toEqual(originalPath.map((node) => node.id));
  });
  it('多层分支记住各自后续路径', () => {
    const original = answer(answer(emptyConversation(), '第一问'), '第二问');
    const firstRoot = original.activeRoot!;
    const other = answer(answer(original, '另一问', ''), '后续');
    const otherPath = path(other);
    expect(path(switchBranch(switchBranch(other, '', firstRoot), '', other.activeRoot!))).toEqual(otherPath);
  });
  it('删除仅影响选中消息，不删除后代或分支结构', () => {
    const original = answer(answer(emptyConversation(), '第一问'), '第二问');
    const nodes = path(original);
    const deleted = deleteMessages(original, new Set([nodes[0]!.id, nodes[2]!.id]));
    expect(path(deleted).map((node) => node.text)).toEqual(['回答：第一问', '回答：第二问']);
    expect(path(deleted, true)).toHaveLength(4);
    expect(history(deleted)).toEqual([{ role: 'assistant', content: '回答：第一问' }, { role: 'assistant', content: '回答：第二问' }]);
  });
  it('停止或失败的部分正文不进入上下文，终态后事件被忽略', () => {
    for (const type of ['stopped', 'error'] as const) {
      const result = append(emptyConversation(), '问题');
      let tree = receive(result.tree, result.assistantId, { type: 'delta', text: '部分回答' });
      tree = receive(tree, result.assistantId, type === 'error' ? { type, message: '错误' } : { type });
      expect(history(tree)).toEqual([{ role: 'user', content: '问题' }]);
      expect(receive(tree, result.assistantId, { type: 'delta', text: '迟到事件' })).toBe(tree);
      expect(exportMarkdown(tree)).toContain('部分回答');
    }
  });
  it('导出运行中元数据与折叠诊断，并标注截断输出', () => {
    const result = append(emptyConversation(), '问题');
    const original = result.tree.nodes[result.assistantId]!;
    result.tree.nodes[result.assistantId] = { ...original, requestId: 'req-1', model: 'model-a',
      protocol: 'messages', historyCount: 2 };
    const trace: Trace = { startedAt: '2026-12-01T00:00:00Z', requestId: 'req-1', model: 'model-a',
      protocol: 'messages', diagnostics: [{ stage: '分析问题', attempts: [{ elapsedMs: 350, result: '解析失败',
        parseError: 'JSON 无效', responseText: '示例输出\n[模型输出已截断]' }] }], search: null, entity: null,
      queries: [], pages: [], stages: [], official: '', historyCount: 2 };
    const running = receive(result.tree, result.assistantId, { type: 'trace', trace });
    const markdown = exportMarkdown(running, Date.parse('2026-12-01T00:01:00Z'));
    expect(markdown).toContain('运行中'); expect(markdown).toContain('请求标识：req-1');
    expect(markdown).toContain('实际发送历史消息：2 条'); expect(markdown).toContain('<details><summary>排查信息</summary>');
    expect(markdown).toContain('模型输出已截断');
  });
  it('导出当前分支完整过程，不含其他分支、删除消息或配置', () => {
    const original = answer(emptyConversation(), '原问题');
    const result = append(original, '新问题', '');
    const trace: Trace = { startedAt: null, requestId: null, model: null, protocol: null, diagnostics: [],
      search: true, entity: '示例', historyCount: 0, official: '已确认', stages: [{ name: '读取资料', elapsedMs: 200 }],
      queries: [{ query: '查询', count: 2, error: null }], pages: [{ url: 'https://example.com', title: 'A|B', queries: ['查询'],
        status: '读取成功', purpose: '回答取材', official: true, excerpt: '摘要\n下一行', sourceId: 1 }] };
    const tree = receive(receive(result.tree, result.assistantId, { type: 'trace', trace }), result.assistantId, { type: 'done' });
    const markdown = exportMarkdown(deleteMessages(tree, new Set([tree.activeRoot!])));
    expect(markdown).not.toContain('原问题'); expect(markdown).not.toContain('新问题');
    expect(markdown).toContain('A\\|B'); expect(markdown).toContain('摘要<br>下一行'); expect(markdown).toContain('读取资料');
    expect(markdown).toContain('| 编号 | 网页 | 查询 | 用途 | 状态 | 官方 | 摘要 |\n|---|');
  });
});


it('导出每轮检索判断和成功纠正记录，兼容旧记录', () => {
  const result = append(emptyConversation(), '解释刚才的命令');
  const trace: Trace = { startedAt: null, requestId: null, model: null, protocol: null, search: false,
    reason: '只解释已有命令，无需新增事实', entity: null, queries: [], pages: [], stages: [], official: '', historyCount: 2,
    diagnostics: [{ stage: '分析问题', attempts: [
      { elapsedMs: 100, result: '解析或校验失败', parseError: 'JSON 无效', responseText: '普通回答' },
      { elapsedMs: 100, result: '校验通过', parseError: null, responseText: null },
    ] }] };
  const tree = receive(result.tree, result.assistantId, { type: 'trace', trace });
  const exported = exportMarkdown(tree);
  expect(exported).toContain('本轮直接回答');
  expect(exported).toContain('判断理由：只解释已有命令，无需新增事实');
  expect(exported).toContain('第 2 次：0.1 秒；校验通过');
  const { reason: _reason, ...legacy } = trace;
  expect(_reason).toBeTruthy();
  expect(exportMarkdown(receive(tree, result.assistantId, { type: 'trace', trace: legacy }))).not.toContain('判断理由：');
  expect(exportMarkdown(receive(tree, result.assistantId, { type: 'trace', trace: { ...trace, search: true } }))).toContain('本轮联网检索');
});
