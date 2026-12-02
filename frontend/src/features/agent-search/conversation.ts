import type { Conversation, Message, PageRecord, RunEvent } from './types';

export function readMethodLabel(method: string) {
  const labels: Record<string, string> = { native_accept: '原生 Markdown 请求', native_link: '声明的 Markdown 地址', native_path: 'Markdown 路径', deepseek: 'DeepSeek fetch' };
  return labels[method] ?? method;
}
export function readingSummary(page: PageRecord) {
  if (page.readMethod === 'deepseek') return '原生失败后 DeepSeek 成功';
  if (page.readMethod?.startsWith('native_')) return '原生读取成功';
  if (page.readAttempts?.some((attempt) => attempt.method === 'deepseek')) return '原生与 DeepSeek 均失败';
  return page.readAttempts?.length ? '原生读取失败' : '';
}

export const emptyConversation = (): Conversation => ({ nodes: {}, roots: [], activeRoot: null });
export function path(tree: Conversation, includeDeleted = false): Message[] {
  const result: Message[] = [];
  let current = tree.activeRoot;
  while (current) {
    const node: Message | undefined = tree.nodes[current];
    if (!node) break;
    if (includeDeleted || !node.deleted) result.push(node);
    current = node.activeChild;
  }
  return result;
}
export function history(tree: Conversation, beforeId?: string) {
  const all = path(tree, true);
  const end = beforeId ? all.findIndex((node) => node.id === beforeId) : all.length;
  return all.slice(0, end).filter((node) => !node.deleted && node.text.trim() && (node.role === 'user' || node.status === 'done'))
    .map(({ role, text }) => ({ role, content: text }));
}
export function append(tree: Conversation, text: string, parentId = path(tree, true).at(-1)?.id ?? '') {
  const userId = crypto.randomUUID(); const assistantId = crypto.randomUUID();
  const base = { deleted: false, error: '', stage: '', sources: [], trace: null, startedAt: Date.now(), elapsedMs: 0 };
  const user: Message = { ...base, id: userId, parentId, role: 'user', text, children: [assistantId], activeChild: assistantId, status: 'done' };
  const assistant: Message = { ...base, id: assistantId, parentId: userId, role: 'assistant', text: '', children: [], activeChild: null, status: 'running' };
  const nodes = { ...tree.nodes, [userId]: user, [assistantId]: assistant };
  if (parentId) { const parent = nodes[parentId]!; nodes[parentId] = { ...parent, children: [...parent.children, userId], activeChild: userId }; }
  return { tree: { nodes, roots: parentId ? tree.roots : [...tree.roots, userId], activeRoot: parentId ? tree.activeRoot : userId }, assistantId };
}
export function switchBranch(tree: Conversation, parentId: string, childId: string): Conversation {
  if (!parentId) return { ...tree, activeRoot: childId };
  return { ...tree, nodes: { ...tree.nodes, [parentId]: { ...tree.nodes[parentId]!, activeChild: childId } } };
}
export function deleteMessages(tree: Conversation, ids: Set<string>): Conversation {
  return { ...tree, nodes: Object.fromEntries(Object.entries(tree.nodes).map(([id, node]) => [id, ids.has(id) ? { ...node, deleted: true } : node])) };
}
export function receive(tree: Conversation, id: string, event: RunEvent): Conversation {
  const node = tree.nodes[id];
  if (!node || node.status !== 'running') return tree;
  const trace = node.trace && (event.type === 'stopped' || event.type === 'error') ? { ...node.trace,
    pages: node.trace.pages.map((page) => page.status === '读取中' || page.status === '待验证'
      ? { ...page, status: event.type === 'stopped' ? '已中断' : '执行失败' } : page) } : node.trace;
  const patch: Partial<Message> = event.type === 'delta' ? { text: node.text + event.text }
    : event.type === 'progress' ? { stage: event.stage } : event.type === 'sources' ? { sources: event.sources }
      : event.type === 'trace' ? { trace: event.trace } : { trace, status: event.type,
        error: event.type === 'error' ? event.message : '', elapsedMs: Date.now() - node.startedAt };
  return { ...tree, nodes: { ...tree.nodes, [id]: { ...node, ...patch } } };
}
function diagnosticMarkdown(diagnostics: NonNullable<Message['trace']>['diagnostics']) {
  const lines = ['<details><summary>排查信息</summary>', ''];
  for (const diagnostic of diagnostics) {
    lines.push(`阶段：${diagnostic.stage}`);
    diagnostic.attempts.forEach((attempt, index) => {
      const parseError = attempt.parseError ? `；解析错误：${attempt.parseError}` : '';
      lines.push(`- 第 ${index + 1} 次：${(attempt.elapsedMs / 1000).toFixed(1)} 秒；${attempt.result}${parseError}`);
      if (attempt.responseText) lines.push('', '模型结构化输出：', '', '```text', attempt.responseText, '```');
    });
    lines.push('');
  }
  lines.push('</details>');
  return lines;
}
export function processMarkdown(node: Message) {
  const trace = node.trace;
  const cell = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', '<br>');
  const pages: PageRecord[] = trace?.pages ?? node.sources.map((source) => ({ ...source, queries: [], status: '读取成功', purpose: '回答取材', sourceId: source.id }));
  return [`### 搜索过程 · ${{ running: '运行中', done: '已完成', stopped: '已停止', error: '失败' }[node.status]}`,
    `开始时间：${new Date(node.startedAt).toISOString()}`, node.requestId ? `请求标识：${node.requestId}` : '',
    node.model ? `模型：${node.model}` : '', node.protocol ? `接口协议：${node.protocol}` : '',
    `实际发送历史消息：${node.historyCount ?? trace?.historyCount ?? 0} 条`,
    `耗时：${(node.elapsedMs / 1000).toFixed(1)} 秒`, node.error, trace?.search === false ? '本轮直接回答（本轮未联网）' : trace?.search === true ? '本轮联网检索' : '',
    trace?.reason ? `判断理由：${trace.reason}` : '',
    trace?.entity ? `实体：${trace.entity}` : '', trace ? `历史消息：${trace.historyCount} 条；${trace.official}` : '',
    ...(trace?.diagnostics.length ? diagnosticMarkdown(trace.diagnostics) : []),
    ...(trace?.queries.map((query) => `- 查询：${query.query} · ${query.error || (query.count === null ? '查询未完成' : `${query.count} 条结果`)}`) ?? []),
    ...(trace?.stages.map((stage, index) => `- ${stage.name}：${(stage.elapsedMs / 1000).toFixed(1)} 秒 · `
      + (index === trace.stages.length - 1 ? { running: '运行中', done: '已完成', stopped: '已停止', error: '失败' }[node.status] : '已完成')) ?? []),
    ...(pages.length ? [['| 编号 | 网页 | 查询 | 用途 | 状态 | 官方 | 摘要 |', '|---|---|---|---|---|---|---|',
      ...pages.map((page) => `| ${page.sourceId ?? ''} | ${cell(page.title)} ${cell(page.url)} | ${cell(page.queries.join('；'))} | `
        + `${cell(page.purpose)} | ${cell(page.status)} | ${page.official ? '是' : ''} | ${cell(page.excerpt)} |`)].join('\n')] : []),
    ...pages.filter((page) => page.readAttempts?.length).map((page) => [
      '<details><summary>网页读取记录</summary>', '', `网页：${cell(page.url)}`, `读取结果：${readingSummary(page)}`,
      page.finalUrl ? `最终地址：${cell(page.finalUrl)}` : '',
      ...page.readAttempts!.map((attempt) => `- ${readMethodLabel(attempt.method)} · ${(attempt.elapsedMs / 1000).toFixed(1)} 秒`
        + `${attempt.statusCode !== null ? ` · HTTP ${attempt.statusCode}` : ''} · ${cell(attempt.error || '成功')}\n`
        + `  请求地址：${cell(attempt.url)}${attempt.finalUrl ? `；最终地址：${cell(attempt.finalUrl)}` : ''}`), '', '</details>',
    ].filter(Boolean).join('\n'))].filter(Boolean).join('\n\n');
}
export function exportMarkdown(tree: Conversation, savedAt = Date.now()) {
  return `# 智能搜索\n\n保存时间：${new Date(savedAt).toISOString()}\n\n` + path(tree).map((node) => `## ${node.role === 'user' ? '用户' : '助手'}\n\n${node.text}`
    + (node.role === 'assistant' ? `\n\n${processMarkdown(node)}` : '')).join('\n\n');
}
