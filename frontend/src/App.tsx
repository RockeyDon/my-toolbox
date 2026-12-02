import { useEffect, useState } from 'react';
import { modules } from './modules';
import { ThemeControl } from './theme/ThemeControl';
import { IconButton } from './components/IconButton';
import { SettingsDialog } from './components/settings/SettingsDialog';

export function App() {
  const [active, setActive] = useState(modules[0]!.id);
  const [visited, setVisited] = useState(() => new Set([active]));
  const [settings, setSettings] = useState<string | null>(null);
  const [lastSettings, setLastSettings] = useState('prompt-debug');
  const settingsShortcut = navigator.platform.includes('Mac') ? '⌘,' : 'Ctrl+,';
  const openSettings = () => {
    if (settings) return;
    const initial = modules.find((module) => module.id === active)?.settings ? active : lastSettings;
    setLastSettings(initial); setSettings(initial);
  };
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || event.shiftKey || !(event.metaKey || event.ctrlKey) || event.key !== ',') return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (!document.querySelector('dialog[open]') || settings) openSettings();
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  });
  const open = (id: string) => { setVisited((current) => current.has(id) ? current : new Set(current).add(id)); setActive(id); };
  return <div className="app-layout">
    <aside className="sidebar">
      <nav aria-label="工具菜单">
        {modules.map(({ id, name, Icon }) => <button key={id} className={`nav-item ${active === id ? 'selected' : ''}`} aria-current={active === id ? 'page' : undefined}
          onClick={() => open(id)}><span className="nav-icon" aria-hidden="true"><Icon /></span>{name}</button>)}
      </nav>
      <div className="sidebar-tools" role="group" aria-label="全局工具"><IconButton icon="settings" label="设置" aria-haspopup="dialog"
        aria-expanded={settings !== null} aria-keyshortcuts={navigator.platform.includes('Mac') ? 'Meta+,' : 'Control+,'}
        title={`设置（${settingsShortcut}）`} onClick={(event) => { event.currentTarget.focus(); openSettings(); }}
      /><ThemeControl /></div>
    </aside>
    {modules.map(({ id, Component }) => visited.has(id) && <div key={id} className="module-view" hidden={active !== id}><Component active={active === id && !settings} /></div>)}
    {settings && <SettingsDialog initial={settings} onSelect={setLastSettings} onClose={() => setSettings(null)} />}
  </div>;
}
