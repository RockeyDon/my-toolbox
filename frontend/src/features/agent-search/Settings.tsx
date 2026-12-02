import { IconButton } from '../../components/IconButton';
import { useImeGuard } from '../../components/useImeGuard';
import { useEffect, useRef, useState } from 'react';
import { useConfigStore } from '../../components/settings/config-store';
import type { SettingsContentProps } from '../../components/settings/types';
import { useSettingsSection } from '../../components/settings/useSettingsSection';
import { ModelFields } from '../../components/model-config/ModelFields';
import { emptyProfile } from '../../components/model-config/types';
import { validateModelProfile } from '../../components/model-config/validate';
import * as api from './api';
import { Icon } from '../../components/Icon';
import { applyOfficial, normalizeDomain, officialKey } from './settings-draft';
import type { Config, Official } from './types';

interface Draft { config: Config; officials: Official[]; blacklist: string[] }
const emptyOfficial = (): Official => ({ entity: '', aliases: [], domain: '', evidenceUrl: '', manual: true });

export function Settings(props: SettingsContentProps) {
  const { config, error } = useConfigStore(api.configStore);
  if (!config) return <div>{error ? <><p role="alert" className="error-message">{error}</p>
    <button className="button" onClick={() => void api.loadConfig().catch(() => undefined)}>重试</button></> : <p role="status">加载中…</p>}</div>;
  return <SettingsContent {...props} config={config} />;
}

function SettingsContent({ config, disabled, onChange }: SettingsContentProps & { config: Config }) {
  const ruleIme = useImeGuard(); const domainIme = useImeGuard();
  const [tab, setTab] = useState('model');
  const [draft, setDraft] = useState<Draft>({ config, officials: [], blacklist: [] });
  const [baseline, setBaseline] = useState(draft);
  const saved = useRef(draft);
  const remember = (next: Draft) => { saved.current = next; setBaseline(next); };
  const [item, setItem] = useState(emptyOfficial); const [original, setOriginal] = useState<Official | null>(null);
  const [domain, setDomain] = useState(''); const [error, setError] = useState('');
  const [editingRule, setEditingRule] = useState(false);
  const [loaded, setLoaded] = useState(false); const [attempt, setAttempt] = useState(0);
  const pendingOfficial = editingRule && JSON.stringify(item) !== JSON.stringify(original ?? emptyOfficial());
  const dirty = pendingOfficial || !!domain.trim() || JSON.stringify(draft) !== JSON.stringify(baseline);
  useEffect(() => {
    let active = true;
    void Promise.all([api.listOfficial(), api.listBlacklist()]).then(([officials, blacklist]) => {
      if (active) { const next = { ...saved.current, officials, blacklist }; saved.current = next; setBaseline(next); setDraft(next); setLoaded(true); }
    }).catch((failure: unknown) => { if (active) setError(String(failure)); });
    return () => { active = false; };
  }, [attempt]);
  const prepare = () => {
    try { if (draft.config.modelProfile) validateModelProfile(draft.config.modelProfile); }
    catch (failure) { setTab('model'); throw failure; }
    let officials = draft.officials;
    try { if (pendingOfficial) officials = applyOfficial(officials, item, original); }
    catch (failure) { setTab('official'); throw failure; }
    let blacklist = draft.blacklist;
    try { if (domain.trim()) blacklist = [...new Set([...blacklist, normalizeDomain(domain)])]; }
    catch (failure) { setTab('blacklist'); throw failure; }
    const next = { ...draft, officials, blacklist };
    return async () => {
      if (JSON.stringify(next.config) !== JSON.stringify(saved.current.config)) {
        const result = await api.saveConfig(next.config); remember({ ...saved.current, config: result });
      }
      for (const entry of next.officials) {
        const previous = saved.current.officials.find((candidate) => officialKey(candidate) === officialKey(entry));
        if (JSON.stringify(previous) !== JSON.stringify(entry)) {
          await api.saveOfficial(entry);
          remember({ ...saved.current, officials: [...saved.current.officials.filter((candidate) => officialKey(candidate) !== officialKey(entry)), entry] });
        }
      }
      for (const entry of saved.current.officials) {
        if (!next.officials.some((candidate) => officialKey(candidate) === officialKey(entry))) {
          await api.deleteOfficial(entry);
          remember({ ...saved.current, officials: saved.current.officials.filter((candidate) => officialKey(candidate) !== officialKey(entry)) });
        }
      }
      for (const entry of next.blacklist) {
        if (!saved.current.blacklist.includes(entry)) {
          await api.saveBlacklist(entry); remember({ ...saved.current, blacklist: [...saved.current.blacklist, entry] });
        }
      }
      for (const entry of saved.current.blacklist) {
        if (!next.blacklist.includes(entry)) {
          await api.deleteBlacklist(entry); remember({ ...saved.current, blacklist: saved.current.blacklist.filter((candidate) => candidate !== entry) });
        }
      }
      setDraft(saved.current); setItem(emptyOfficial()); setOriginal(null); setEditingRule(false); setDomain(''); setError('');
    };
  };
  useSettingsSection(onChange, loaded ? { dirty, prepare } : null);
  const stageOfficial = () => {
    try {
      setDraft({ ...draft, officials: applyOfficial(draft.officials, item, original) });
      setItem(emptyOfficial()); setOriginal(null); setEditingRule(false); setError('');
    } catch (failure) { setError(String(failure)); }
  };
  const stageDomain = () => {
    try { setDraft({ ...draft, blacklist: [...new Set([...draft.blacklist, normalizeDomain(domain)])] }); setDomain(''); setError(''); }
    catch (failure) { setError(String(failure)); }
  };
  const unavailable = disabled || !loaded;
  return <div className="settings-content">
    <div className="as-tabs" role="tablist" aria-label="搜索设置">
      {([['model', '模型与密钥'], ['official', '官方站点'], ['blacklist', '黑名单']] as const).map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={tab === id} className="as-tab" disabled={disabled}
          onClick={() => { setTab(id); setError(''); }}>{label}</button>)}
    </div>
    {error && <p role="alert" className="error-message">{error}</p>}
    {!loaded && !error && <p role="status">加载中…</p>}
    {!loaded && error && <button className="button" onClick={() => { setError(''); setAttempt(attempt + 1); }}>重试</button>}
    {tab === 'model' && <div className="settings-scroll"><div className="as-model-fields">
      <ModelFields value={draft.config.modelProfile ?? emptyProfile()} disabled={unavailable}
        onChange={(patch) => setDraft({ ...draft, config: { ...draft.config, modelProfile: { ...(draft.config.modelProfile ?? emptyProfile()), ...patch } } })} />
      <label className="wide">DeepSeek 搜索 API Key（可选）<input aria-label="搜索 API Key" placeholder="留空使用对话模型的 API Key"
        type="password" autoComplete="off" value={draft.config.searchApiKey} disabled={unavailable}
        onChange={(event) => setDraft({ ...draft, config: { ...draft.config, searchApiKey: event.target.value } })} /></label>
    </div><p className="as-muted">配置和规则会保存；对话仅在本次运行中保留。</p></div>}
    {tab === 'official' && <section className="as-rules-section settings-scroll">
      <div className="as-rules-heading"><div><h2>官方站点 <span>{draft.officials.length}</span></h2><p>指定实体的官方域名，优先从这些站点取材。</p></div>
        {!editingRule && <button className="button as-add-rule" disabled={unavailable} onClick={() => {
          setItem(emptyOfficial()); setOriginal(null); setEditingRule(true);
        }}><Icon name="plus" />添加站点</button>}</div>
      {editingRule && <form {...ruleIme.formProps} className="as-rule-editor" onSubmit={(event) => { event.preventDefault(); stageOfficial(); }}>
        <div className="as-rule-editor-heading"><strong>{original ? '编辑站点' : '添加站点'}</strong></div>
        <div className="as-model-fields"><label>实体名称<input required disabled={unavailable} value={item.entity} placeholder="例如：Redis" autoFocus
          onChange={(event) => setItem({ ...item, entity: event.target.value })} /></label>
          <label>官方域名<input required disabled={unavailable} value={item.domain} placeholder="redis.io"
            onChange={(event) => setItem({ ...item, domain: event.target.value })} /></label>
          <label className="wide">别名（逗号分隔）<input disabled={unavailable} value={item.aliases.join(',')} placeholder="可选，例如：Redis OSS"
            onChange={(event) => setItem({ ...item, aliases: event.target.value.split(/[,，]/) })} /></label></div>
        <div className="as-rule-editor-actions"><button className="button" disabled={unavailable}>完成编辑</button></div>
      </form>}
      <div className="as-rule-list">{draft.officials.map((entry) => <div key={officialKey(entry)} className="as-rule">
        <div className="as-rule-content"><div className="as-rule-title"><strong>{entry.entity}</strong>
          <span className="as-rule-badge">{entry.manual ? '人工维护' : '自动发现'}</span></div>
          <span className="as-rule-domain">{entry.domain}</span>{entry.aliases.length > 0 && <small>{entry.aliases.join(' · ')}</small>}</div>
        <div className="as-rule-tools"><IconButton icon="edit" compact label={`编辑 ${entry.entity}`} title="编辑" disabled={unavailable || editingRule}
          onClick={() => { setItem(entry); setOriginal(entry); setEditingRule(true); }} />
          <IconButton icon="trash" compact danger label={`删除 ${entry.entity}`} title="删除" disabled={unavailable || editingRule}
            onClick={() => setDraft({ ...draft, officials: draft.officials.filter((candidate) => officialKey(candidate) !== officialKey(entry)) })} /></div>
      </div>)}{loaded && !draft.officials.length && !editingRule && <p className="as-rule-empty">尚未配置官方站点</p>}</div>
    </section>}
    {tab === 'blacklist' && <section className="as-rules-section settings-scroll">
      <div className="as-rules-heading"><div><h2>黑名单 <span>{draft.blacklist.length}</span></h2><p>跳过这些域名及其子域名的搜索结果。</p></div></div>
      <form {...domainIme.formProps} className="as-domain-add" onSubmit={(event) => { event.preventDefault(); stageDomain(); }}>
        <input aria-label="屏蔽域名" required disabled={unavailable} value={domain} placeholder="输入要屏蔽的域名，例如 example.com"
          onChange={(event) => setDomain(event.target.value)} />
        <button className="button as-add-rule" disabled={unavailable || !domain.trim()}><Icon name="plus" />添加域名</button></form>
      <div className="as-rule-list">{draft.blacklist.map((entry) => <div key={entry} className="as-rule">
        <span className="as-rule-domain">{entry}</span><IconButton icon="trash" compact danger label={`删除 ${entry}`} title="移出黑名单" disabled={unavailable}
          onClick={() => setDraft({ ...draft, blacklist: draft.blacklist.filter((candidate) => candidate !== entry) })} />
      </div>)}{loaded && !draft.blacklist.length && <p className="as-rule-empty">尚未屏蔽任何域名</p>}</div>
    </section>}
  </div>;
}
