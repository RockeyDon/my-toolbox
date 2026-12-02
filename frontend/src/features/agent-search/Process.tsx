import type { Message, PageRecord } from './types';
import { readingSummary, readMethodLabel } from './conversation';

const statusLabel = { running: '运行中', done: '已完成', stopped: '已停止', error: '失败' };
export function Process({ message, openUrl }: { message: Message; openUrl: (url: string) => void }) {
  const trace = message.trace;
  const pages: PageRecord[] = trace?.pages ?? message.sources.map((source) => ({ ...source, sourceId: source.id, queries: [], status: '读取成功', purpose: '回答取材' }));
  return <details className="as-process"><summary>搜索过程 · {message.status === 'running' ? message.stage || '等待开始' : statusLabel[message.status]}
    {' · '}{message.sources.length} 个来源{message.status !== 'running' && ` · ${(message.elapsedMs / 1000).toFixed(1)} 秒`}</summary>
    {trace && <><p>{trace.search === false ? '本轮直接回答（未联网）' : trace.search ? '本轮联网检索' : '正在分析问题'}
      {trace.entity && ` · 实体：${trace.entity}`} · 携带 {trace.historyCount} 条历史消息</p>
      {trace.reason && <p>判断理由：{trace.reason}</p>}
      {trace.diagnostics?.map((diagnostic, index) => <details key={index}><summary>{diagnostic.stage} · 请求诊断</summary>
        {diagnostic.attempts.map((attempt, number) => <div key={number}><p>第 {number + 1} 次 · {(attempt.elapsedMs / 1000).toFixed(1)} 秒 · {attempt.result}</p>
          {attempt.parseError && <p>{attempt.parseError}</p>}{attempt.responseText && <pre>{attempt.responseText}</pre>}</div>)}
      </details>)}
      {trace.official && <p>{trace.official}</p>}
      {trace.queries.length > 0 && <ul>{trace.queries.map((query, index) => <li key={index}>{query.query} — {query.error
        || (query.count === null ? statusLabel[message.status] : `${query.count} 条结果`)}</li>)}</ul>}
      <div className="as-stages">{trace.stages.map((stage, index) => <span key={stage.name}>{stage.name} {(stage.elapsedMs / 1000).toFixed(1)}s
        {' · '}{index === trace.stages.length - 1 ? statusLabel[message.status] : '已完成'}</span>)}</div></>}
    {pages.length > 0 && <div className="as-table-scroll"><table><thead><tr><th>网页</th><th>用途 / 查询</th><th>状态</th><th>摘要 / 原因</th></tr></thead>
      <tbody>{pages.map((page) => <tr key={page.url} id={page.sourceId ? `source-${message.id}-${page.sourceId}` : undefined}>
        <td><button className="as-link" onClick={() => openUrl(page.url)}>{page.sourceId && `[${page.sourceId}] `}{page.title || page.url}</button>
          {page.official && <strong className="as-official">官方</strong>}<small>{page.url}</small></td>
        <td>{page.purpose}<small>{page.queries.join('；')}</small></td><td>{page.status}
          {readingSummary(page) && <small>{readingSummary(page)}</small>}
          {!!page.readAttempts?.length && <details><summary>读取记录</summary>{page.readAttempts.map((attempt, index) => <div key={index}>
            <p>{readMethodLabel(attempt.method)} · {(attempt.elapsedMs / 1000).toFixed(1)} 秒
              {attempt.statusCode !== null && ` · HTTP ${attempt.statusCode}`} · {attempt.error || '成功'}</p>
            <small>{attempt.url}</small>{attempt.finalUrl && attempt.finalUrl !== attempt.url && <small>最终地址：{attempt.finalUrl}</small>}
          </div>)}</details>}
        </td><td>{page.excerpt}</td>
      </tr>)}</tbody></table></div>}
  </details>;
}
