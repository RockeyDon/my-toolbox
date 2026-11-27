import { useState } from 'react';
import { modules } from './modules';

export function App() {
  const [active, setActive] = useState(modules[0]!.id);
  const [visited, setVisited] = useState(() => new Set([active]));
  const open = (id: string) => { setVisited((current) => current.has(id) ? current : new Set(current).add(id)); setActive(id); };
  return <div className="app-layout">
    <aside className="sidebar">
      <nav aria-label="工具菜单">
        {modules.map(({ id, name, Icon }) => <button key={id} className={`nav-item ${active === id ? 'selected' : ''}`} aria-current={active === id ? 'page' : undefined}
          onClick={() => open(id)}><span className="nav-icon" aria-hidden="true"><Icon /></span>{name}</button>)}
      </nav>
    </aside>
    {modules.map(({ id, Component }) => visited.has(id) && <div key={id} className="module-view" hidden={active !== id}><Component active={active === id} /></div>)}
  </div>;
}
