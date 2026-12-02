export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = Exclude<ThemeMode, 'system'>;
export interface ThemeConfig { version: 1; mode: ThemeMode }
interface Media {
  matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}
export function resolveTheme(mode: ThemeMode, systemDark: boolean): ResolvedTheme {
  return mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
}
function validate(config: ThemeConfig): ThemeConfig {
  if (!config || config.version !== 1 || !['light', 'dark', 'system'].includes(config.mode)) throw new Error('主题配置无效');
  return config;
}
export function createThemeStore(deps: {
  load: () => Promise<ThemeConfig>; save: (config: ThemeConfig) => Promise<ThemeConfig>;
  media: Media; apply: (theme: ResolvedTheme) => void;
}) {
  let state = { ready: false, mode: 'light' as ThemeMode, resolved: 'light' as ResolvedTheme, busy: false, error: '' };
  let pending: Promise<void> | undefined;
  const listeners = new Set<() => void>();
  const publish = (patch: Partial<typeof state>) => { state = { ...state, ...patch }; listeners.forEach((listener) => listener()); };
  const apply = (mode: ThemeMode) => {
    const resolved = resolveTheme(mode, deps.media.matches);
    deps.apply(resolved); publish({ mode, resolved });
  };
  const systemChanged = () => { if (state.ready) apply(state.mode); };
  const load = () => {
    if (pending) return pending;
    publish({ busy: true, error: '' });
    pending = deps.load().then((value) => {
      const config = validate(value); apply(config.mode); publish({ ready: true });
    }).catch((error: unknown) => publish({ error: String(error) })).finally(() => { pending = undefined; publish({ busy: false }); });
    return pending;
  };
  const save = async (mode: ThemeMode) => {
    if (state.busy || !state.ready) return;
    if (mode === state.mode) return;
    publish({ busy: true, error: '' });
    try { const config = validate(await deps.save({ version: 1, mode })); apply(config.mode); }
    catch (error: unknown) { publish({ error: String(error) }); }
    finally { publish({ busy: false }); }
  };
  return {
    getSnapshot: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    start: () => { deps.media.addEventListener('change', systemChanged); if (!state.ready) void load();
      return () => deps.media.removeEventListener('change', systemChanged); },
    load, save, toggle: () => save(state.resolved === 'light' ? 'dark' : 'light'),
  };
}
