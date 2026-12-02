import { useEffect, type ReactNode } from 'react';
import { themeStore, useTheme } from './runtime';
import './theme-control.css';

export function ThemeRoot({ children }: { children: ReactNode }) {
  const state = useTheme();
  useEffect(() => themeStore.start(), []);
  if (!state.ready) return state.error ? <div className="theme-startup" role="alert">
    <p>读取主题配置失败：{state.error}</p><button className="button" disabled={state.busy} onClick={() => void themeStore.load()}>重试</button>
  </div> : null;
  return children;
}
