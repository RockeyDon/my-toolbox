import { useEffect, useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { IconButton } from '../../components/IconButton';
import { useImeGuard } from '../../components/useImeGuard';
import { shortDate } from './dates';
import { ABANDONED_AT } from './constants';
import * as api from './api';
import type { Filter, SearchHit } from './types';
const filters: { value: Filter; label: string }[] = [
 { value: 'all', label: '全部' }, { value: 'task', label: '任务' },
  { value: 'note', label: '记录' }, { value: 'answer', label: '结论' }];
export function Highlight({ text, query }: { text: string; query: string }) {
  const terms = query.trim().split(/\s+/).filter(Boolean).sort((a, b) => b.length - a.length);
  if (!terms.length) return <>{text}</>;
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  return <>{parts.map((part, index) => index % 2 ? <mark key={index}>{part}</mark> : part)}</>;
}
export function SearchPalette({ onClose, locate }: { onClose: () => void; locate: (taskId: string, lineId: string | null) => void }) {
  const [query, setQuery] = useState(''); const [filter, setFilter] = useState<Filter>('all'); const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0); const [error, setError] = useState(''); const [pending, setPending] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const ime = useImeGuard();
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      setPending(true); void api.search(query, filter).then((result) => { if (current) { setHits(result); setActive(0); setError(''); } })
        .catch((e: unknown) => { if (current) { setError(String(e)); setHits([]); } }).finally(() => { if (current) setPending(false); });
    }, 150);
    return () => { current = false; clearTimeout(timer); };
  }, [query, filter]);
  useEffect(() => { list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [active]);
  const choose = (hit: SearchHit, keep = false) => { locate(hit.taskId, hit.lineId); if (!keep) onClose(); };
  return <Modal title="搜索任务和记录" onCancel={onClose} className="tl-search-dialog">
    <IconButton icon="close" compact className="tl-search-close" label="关闭搜索" onClick={onClose} />
    <div onCompositionStart={ime.onCompositionStart} onCompositionEnd={ime.onCompositionEnd} onKeyDown={(event) => {
      if (ime.shouldIgnoreKey(event)) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault();
        setActive((index) => Math.max(0, Math.min(hits.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)))); }
      if (event.key === 'Enter' && hits[active]) { event.preventDefault(); choose(hits[active], event.metaKey || event.ctrlKey); }
    }}>
      <input autoFocus aria-label="搜索关键词" placeholder="搜索标题、记录和结论" value={query} onChange={(event) => setQuery(event.target.value)} />
      <div className="tl-search-filters" aria-label="搜索范围">{filters.map((item) => <button key={item.value} className={filter === item.value ? 'selected' : ''}
        aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>{item.label}</button>)}</div>
      {error && <p role="alert" className="error-message">{error}</p>}
      <div ref={list} className="tl-search-results" role="listbox" aria-label="搜索结果">
        {hits.map((hit, index) => <div key={`${hit.taskId}-${hit.lineId}`}>
          {(index === 0 || hits[index - 1]!.taskId !== hit.taskId) && <h3><Highlight text={hit.title} query={query} />
            <small>{hit.doneAt === ABANDONED_AT ? '已放弃' : hit.status === 'done' ? '已完成' : '进行中'}</small></h3>}
          <button className="tl-search-hit" role="option" aria-selected={index === active} onPointerMove={() => setActive(index)} onClick={() => choose(hit)}>
            <span><Highlight text={hit.text} query={query} /></span><time>{shortDate(hit.at)}</time>
          </button></div>)}
        {!hits.length && <p className="tl-muted">{pending ? '搜索中…' : query.trim() ? '没有匹配的任务或记录' : '输入关键词开始搜索'}</p>}
      </div><footer className="tl-search-footer">↑↓ 选择 · Enter 定位 · ⌘Enter 保持浮层 · Esc 返回 <span>{hits.length} 条结果</span></footer>
    </div>
  </Modal>;
}
