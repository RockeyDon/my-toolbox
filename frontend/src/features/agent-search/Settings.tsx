import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { ModelFields } from '../../components/model-config/ModelFields';
import { emptyProfile } from '../../components/model-config/types';
import * as api from './api';
import { Icon } from './Icon';
import type { Config, Official } from './types';

const emptyOfficial = (): Official => ({ entity: '', aliases: [], domain: '', evidenceUrl: '', manual: true });
export function Settings({ config, onSave, onClose }: { config: Config; onSave: (config: Config) => void; onClose: () => void }) {
  const [tab, setTab] = useState('model'); const [draft, setDraft] = useState(config);
  const [officials, setOfficials] = useState<Official[]>([]); const [blacklist, setBlacklist] = useState<string[]>([]);
  const [item, setItem] = useState(emptyOfficial); const [original, setOriginal] = useState<Official | null>(null);
  const [domain, setDomain] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [editingRule, setEditingRule] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const reload = async () => { const [nextOfficial, nextBlacklist] = await Promise.all([api.listOfficial(), api.listBlacklist()]);
    setOfficials(nextOfficial); setBlacklist(nextBlacklist); setLoaded(true); };
  useEffect(() => { let active = true; void Promise.all([api.listOfficial(), api.listBlacklist()]).then(([nextOfficial, nextBlacklist]) => {
    if (active) { setOfficials(nextOfficial); setBlacklist(nextBlacklist); setLoaded(true); }
  }).catch((failure: unknown) => { if (active) setError(String(failure)); }); return () => { active = false; }; }, []);
  const perform = async (action: () => Promise<unknown>) => { setBusy(true); setError('');
    try { await action(); } catch (failure) { setError(String(failure)); } finally { setBusy(false); } };
  return <Modal title="智能搜索 · 设置" onCancel={() => { if (!busy) onClose(); }} className="as-settings">
    <div className="as-tabs" role="tablist" aria-label="搜索设置">
      {([['model', '模型与密钥'], ['official', '官方站点'], ['blacklist', '黑名单']] as const).map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={tab === id} className="as-tab"
          disabled={busy} onClick={() => setTab(id)}>{label}</button>)}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    {tab === 'model' && <form onSubmit={(event) => { event.preventDefault(); void perform(async () => { onSave(await api.saveConfig(draft)); onClose(); }); }}>
      <div className="as-model-fields"><ModelFields value={draft.modelProfile ?? emptyProfile()} disabled={busy}
        onChange={(patch) => setDraft((current) => ({ ...current, modelProfile: { ...(current.modelProfile ?? emptyProfile()), ...patch } }))} />
        <label className="wide">DeepSeek 搜索 API Key（可选）<input aria-label="搜索 API Key" placeholder="留空使用对话模型的 API Key" type="password" autoComplete="off" value={draft.searchApiKey}
          disabled={busy} onChange={(event) => setDraft({ ...draft, searchApiKey: event.target.value })} /></label>
      </div><p className="as-muted">配置和规则会保存；对话仅在本次运行中保留。</p>
      <div className="dialog-actions"><button type="button" className="button" disabled={busy} onClick={onClose}>取消</button>
        <button className="button primary" disabled={busy}>保存</button></div>
    </form>}
    {tab === 'official' && <section className="as-rules-section">
      <div className="as-rules-heading"><div><h2>官方站点 <span>{officials.length}</span></h2><p>指定实体的官方域名，优先从这些站点取材。</p></div>
        {!editingRule && <button className="button as-add-rule" disabled={busy || !loaded} onClick={() => {
          setItem(emptyOfficial()); setOriginal(null); setEditingRule(true);
        }}><Icon name="plus" />添加站点</button>}</div>
      {editingRule && <form className="as-rule-editor" onSubmit={(event) => { event.preventDefault(); void perform(async () => {
        await api.saveOfficial({ ...item, manual: true, aliases: item.aliases.map((alias) => alias.trim()).filter(Boolean) });
        const sameEntity = original?.entity.toLowerCase() === item.entity.trim().toLowerCase();
        const sameDomain = original?.domain === item.domain.trim().toLowerCase().replace(/\.$/, '');
        if (original && (!sameEntity || !sameDomain)) await api.deleteOfficial(original);
        await reload(); setItem(emptyOfficial()); setOriginal(null); setEditingRule(false);
      }); }}>
        <div className="as-rule-editor-heading"><strong>{original ? '编辑站点' : '添加站点'}</strong>
          <button type="button" className="as-icon-button" aria-label="取消编辑站点" title="取消" disabled={busy}
            onClick={() => setEditingRule(false)}><Icon name="close" /></button></div>
        <div className="as-model-fields"><label>实体名称<input required disabled={busy} value={item.entity} placeholder="例如：Redis" autoFocus
          onChange={(event) => setItem({ ...item, entity: event.target.value })} /></label>
          <label>官方域名<input required disabled={busy} value={item.domain} placeholder="redis.io"
            onChange={(event) => setItem({ ...item, domain: event.target.value })} /></label>
          <label className="wide">别名（逗号分隔）<input disabled={busy} value={item.aliases.join(',')} placeholder="可选，例如：Redis OSS"
            onChange={(event) => setItem({ ...item, aliases: event.target.value.split(/[,，]/) })} /></label></div>
        <div className="as-rule-editor-actions"><button type="button" className="button" disabled={busy} onClick={() => setEditingRule(false)}>取消</button>
          <button className="button primary" disabled={busy}>{original ? '保存修改' : '添加站点'}</button></div>
      </form>}
      <div className="as-rule-list">{officials.map((entry) => <div key={`${entry.entity}:${entry.domain}`} className="as-rule">
        <div className="as-rule-content"><div className="as-rule-title"><strong>{entry.entity}</strong>
          <span className="as-rule-badge">{entry.manual ? '人工维护' : '自动发现'}</span></div>
          <span className="as-rule-domain">{entry.domain}</span>{entry.aliases.length > 0 && <small>{entry.aliases.join(' · ')}</small>}</div>
        <div className="as-rule-tools"><button className="as-icon-button" aria-label={`编辑 ${entry.entity}`} title="编辑" disabled={busy}
          onClick={() => { setItem(entry); setOriginal(entry); setEditingRule(true); }}><Icon name="edit" /></button>
          <button className="as-icon-button as-danger" aria-label={`删除 ${entry.entity}`} title="删除" disabled={busy}
            onClick={() => void perform(async () => { await api.deleteOfficial(entry); await reload(); })}><Icon name="trash" /></button></div>
      </div>)}{loaded && !officials.length && !editingRule && <p className="as-rule-empty">尚未配置官方站点</p>}</div>
    </section>}
    {tab === 'blacklist' && <section className="as-rules-section">
      <div className="as-rules-heading"><div><h2>黑名单 <span>{blacklist.length}</span></h2><p>跳过这些域名及其子域名的搜索结果。</p></div></div>
      <form className="as-domain-add" onSubmit={(event) => { event.preventDefault(); void perform(async () => {
        await api.saveBlacklist(domain); await reload(); setDomain('');
      }); }}>
        <input aria-label="屏蔽域名" required disabled={busy || !loaded} value={domain} placeholder="输入要屏蔽的域名，例如 example.com"
          onChange={(event) => setDomain(event.target.value)} />
        <button className="button as-add-rule" disabled={busy || !loaded || !domain.trim()}><Icon name="plus" />添加域名</button></form>
      <div className="as-rule-list">{blacklist.map((entry) => <div key={entry} className="as-rule">
        <span className="as-rule-domain">{entry}</span><button className="as-icon-button as-danger" aria-label={`删除 ${entry}`} title="移出黑名单" disabled={busy}
          onClick={() => void perform(async () => { await api.deleteBlacklist(entry); await reload(); })}><Icon name="trash" /></button>
      </div>)}{loaded && !blacklist.length && <p className="as-rule-empty">尚未屏蔽任何域名</p>}</div>
    </section>}
    {tab !== 'model' && <div className="dialog-actions"><button className="button" disabled={busy} onClick={onClose}>完成</button></div>}
  </Modal>;
}
