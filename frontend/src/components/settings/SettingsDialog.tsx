import { useCallback, useEffect, useRef, useState } from 'react';
import { modules, type ToolModule } from '../../modules';
import { Modal } from '../Modal';
import { IconButton } from '../IconButton';
import type { SettingsSection } from './types';
import './settings.css';

function SettingsPanel({ module, active, disabled, onChange }: {
  module: ToolModule; active: boolean; disabled: boolean; onChange: (id: string, section: SettingsSection | null) => void;
}) {
  const register = useCallback((section: SettingsSection | null) => onChange(module.id, section), [module.id, onChange]);
  const Content = module.settings!.Component;
  return <section className="settings-panel" aria-label={`${module.name}设置`} hidden={!active}>
    <h3>{module.name}</h3><Content disabled={disabled} onChange={register} />
  </section>;
}

export function SettingsDialog({ initial, onSelect, onClose }: { initial: string; onSelect: (id: string) => void; onClose: () => void }) {
  const entries = modules.filter((module) => module.settings);
  const [selected, setSelected] = useState(initial);
  const [visited, setVisited] = useState(() => new Set([initial]));
  const [ready, setReady] = useState(() => new Set<string>());
  const sections = useRef(new Map<string, SettingsSection>());
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const [scrolling, setScrolling] = useState(false);
  const scrollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (scrollTimer.current !== null) clearTimeout(scrollTimer.current); }, []);
  const showScrollbar = () => {
    setScrolling(true);
    if (scrollTimer.current !== null) clearTimeout(scrollTimer.current);
    scrollTimer.current = setTimeout(() => { setScrolling(false); scrollTimer.current = null; }, 650);
  };
  const onChange = useCallback((id: string, section: SettingsSection | null) => {
    if (section) sections.current.set(id, section); else sections.current.delete(id);
    setReady((current) => {
      if (current.has(id) === !!section) return current;
      const next = new Set(current); if (section) next.add(id); else next.delete(id); return next;
    });
  }, []);
  const select = (id: string) => {
    setVisited((current) => current.has(id) ? current : new Set(current).add(id)); setSelected(id); onSelect(id);
  };
  const close = () => { if (!saving.current) onClose(); };
  const save = async () => {
    if (saving.current || ready.size !== visited.size) return;
    saving.current = true; setBusy(true); setError('');
    let current = selected;
    try {
      const actions: { id: string; write: () => Promise<void> }[] = [];
      for (const entry of entries) {
        const section = sections.current.get(entry.id);
        if (section?.dirty) { current = entry.id; actions.push({ id: entry.id, write: section.prepare() }); }
      }
      for (const action of actions) { current = action.id; await action.write(); }
      onClose();
    } catch (failure) {
      select(current); setError(`${entries.find((entry) => entry.id === current)!.name}：${String(failure)}`);
    } finally { saving.current = false; setBusy(false); }
  };
  return <Modal title="设置" className="settings-dialog" onCancel={close}>
    <IconButton icon="close" label="关闭设置" className="settings-close" disabled={busy} onClick={close} />
    <div className={`settings-layout ${scrolling ? 'is-scrolling' : ''}`} onScrollCapture={showScrollbar}>
      <nav className="settings-nav" aria-label="设置分类">
        {entries.map((module) => <button key={module.id} type="button" className={`nav-item ${selected === module.id ? 'selected' : ''}`}
          aria-current={selected === module.id ? 'page' : undefined} disabled={busy} onClick={() => select(module.id)}>{module.name}</button>)}
      </nav>
      {entries.filter((entry) => visited.has(entry.id)).map((module) => <SettingsPanel key={module.id} module={module}
        active={selected === module.id} disabled={busy} onChange={onChange} />)}
    </div>
    <footer className="settings-footer">
      {error && <p className="error-message" role="alert">{error}</p>}
      <div className="settings-actions"><button type="button" className="button" disabled={busy} onClick={close}>取消</button>
        <button type="button" className="button primary" disabled={busy || ready.size !== visited.size} onClick={() => void save()}>
          {busy ? '保存中…' : '保存'}</button></div>
    </footer>
  </Modal>;
}
