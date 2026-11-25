import { useState } from 'react';
import { CharacterTools } from './features/characters/CharacterTools';
import { QuickCommands } from './features/quick-commands/QuickCommands';
import { PromptDebug } from './features/prompt-debug/PromptDebug';

export function App() {
  const [module, setModule] = useState<'characters' | 'commands' | 'prompt'>('characters');
  const [commandsVisited, setCommandsVisited] = useState(false);
  const [promptVisited, setPromptVisited] = useState(false);
  return <div className="app-layout">
    <aside className="sidebar">
      <nav aria-label="工具菜单">
        <button className={`nav-item ${module === 'characters' ? 'selected' : ''}`} aria-current={module === 'characters' ? 'page' : undefined}
          onClick={() => setModule('characters')}><span className="nav-icon" aria-hidden="true">{'{ }'}</span>字符工具</button>
        <button className={`nav-item ${module === 'commands' ? 'selected' : ''}`} aria-current={module === 'commands' ? 'page' : undefined}
          onClick={() => { setCommandsVisited(true); setModule('commands'); }}><span className="nav-icon" aria-hidden="true">&gt;_</span>快捷命令</button>
        <button className={`nav-item ${module === 'prompt' ? 'selected' : ''}`} aria-current={module === 'prompt' ? 'page' : undefined}
          onClick={() => { setPromptVisited(true); setModule('prompt'); }}><span className="nav-icon" aria-hidden="true">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 7.5V6a3 3 0 0 1 6 0v1.5" /><rect x="7" y="7.5" width="10" height="12" rx="5" />
            <path d="M12 11v8.5M3.5 9.5 7 11M20.5 9.5 17 11M3 14h4M17 14h4M3.5 19 7 17M20.5 19 17 17" /></svg></span>Prompt调试</button>
      </nav>
    </aside>
    <div className="module-view" hidden={module !== 'characters'}><CharacterTools /></div>
    {commandsVisited && <div className="module-view" hidden={module !== 'commands'}><QuickCommands /></div>}
    {promptVisited && <div className="module-view" hidden={module !== 'prompt'}><PromptDebug /></div>}
  </div>;
}
