import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { IconButton } from '../components/IconButton';
import { themeStore, useTheme } from './runtime';
import type { ThemeMode } from './store';

const options = [
  { mode: 'light', icon: 'sun', label: '亮色' },
  { mode: 'dark', icon: 'moon', label: '暗色' },
  { mode: 'system', icon: 'monitor', label: '跟随系统' },
] as const;
export function ThemeControl() {
  const state = useTheme();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const held = useRef(false);
  const keyHeld = useRef(false);
  const cancelled = useRef(false);
  const clear = () => { clearTimeout(timer.current); timer.current = undefined; };
  const close = () => { setOpen(false); trigger.current?.focus(); };
  const begin = () => {
    clear(); held.current = false; cancelled.current = false;
    timer.current = setTimeout(() => { timer.current = undefined; held.current = true; setOpen(true); }, 500);
  };
  const cancel = () => { if (timer.current) { cancelled.current = true; clear(); } };
  const choose = (mode: ThemeMode) => { close(); void themeStore.save(mode); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const blur = () => { clear(); setOpen(false); };
    document.addEventListener('pointerdown', outside);
    window.addEventListener('blur', blur);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('blur', blur); };
  }, [open]);
  useEffect(() => {
    const blur = () => { cancelled.current = true; clear(); };
    window.addEventListener('blur', blur);
    return () => window.removeEventListener('blur', blur);
  }, []);
  const keydown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && open) { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (!open) return;
    if (keyHeld.current && event.repeat && ['Enter', ' '].includes(event.key)) { event.preventDefault(); return; }
    const buttons = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button') ?? []);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowLeft: (index + 2) % 3, ArrowRight: (index + 1) % 3, Home: 0, End: 2 }[event.key];
    if (next !== undefined) { event.preventDefault(); buttons[next]?.focus(); }
  };
  const target = state.resolved === 'light' ? '暗色' : '亮色';
  return <div className="theme-control" ref={root} onKeyDown={keydown}
    onKeyUpCapture={(event) => {
      if (keyHeld.current && ['Enter', ' '].includes(event.key)) {
        keyHeld.current = false; if (held.current) { event.preventDefault(); event.stopPropagation(); }
      }
    }}
    onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) { cancel(); setOpen(false); } }}>
    <IconButton ref={trigger} icon={state.resolved === 'light' ? 'moon' : 'sun'} label={`切换到${target}主题`} disabled={state.busy}
      title={`当前：${options.find((option) => option.mode === state.mode)!.label}；短按切换到${target}，长按选择主题`}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? 'theme-menu' : undefined}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault(); event.currentTarget.focus(); if (!open) begin();
      }} onPointerUp={clear} onPointerLeave={cancel}
      onPointerCancel={() => { cancelled.current = true; clear(); }} onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (['Enter', ' '].includes(event.key)) { event.preventDefault(); if (!event.repeat && !open) { keyHeld.current = true; begin(); } }
      }}
      onKeyUp={(event) => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault(); clear();
        if (!held.current && !cancelled.current && !open) void themeStore.toggle();
      }}
      onClick={() => { clear(); if (!held.current && !cancelled.current && !open) void themeStore.toggle(); }} />
    {open && <div id="theme-menu" ref={menu} className="theme-menu" role="menu" aria-label="主题模式" onPointerDown={(event) => event.preventDefault()}>
      {options.map((option) => <IconButton key={option.mode} role="menuitemradio" aria-checked={state.mode === option.mode}
        icon={option.icon} label={option.label} onClick={() => choose(option.mode)} />)}
    </div>}
    {state.error && !open && <div className="theme-error" role="alert">{state.error}</div>}
  </div>;
}
