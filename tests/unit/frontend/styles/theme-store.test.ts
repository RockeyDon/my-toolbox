import { describe, expect, it, vi } from 'vitest';
import { createThemeStore, type ThemeConfig } from '../../../../frontend/src/theme/store';

function fixture(mode: ThemeConfig['mode'] = 'light') {
  const handlers = new Set<() => void>();
  const media = { matches: false, addEventListener: (_: string, handler: () => void) => { handlers.add(handler); },
    removeEventListener: (_: string, handler: () => void) => { handlers.delete(handler); } };
  const load = vi.fn(async (): Promise<ThemeConfig> => ({ version: 1, mode }));
  const save = vi.fn(async (config: ThemeConfig) => config);
  const apply = vi.fn(); const store = createThemeStore({ media, load, save, apply });
  const system = (dark: boolean) => { media.matches = dark; handlers.forEach((handler) => handler()); };
  return { store, media, load, save, apply, system, handlers };
}
describe('theme state', () => {
  it('resolves system changes and exits system mode on short press using the visible theme', async () => {
    const f = fixture('system'); const stop = f.store.start(); await f.store.load();
    expect(f.store.getSnapshot()).toMatchObject({ mode: 'system', resolved: 'light' });
    f.system(true); expect(f.store.getSnapshot().resolved).toBe('dark');
    await f.store.toggle(); expect(f.save).toHaveBeenLastCalledWith({ version: 1, mode: 'light' });
    f.system(true); expect(f.store.getSnapshot()).toMatchObject({ mode: 'light', resolved: 'light' });
    stop(); expect(f.handlers.size).toBe(0);
  });
  it('deduplicates initialization, rejects invalid contracts and allows retry', async () => {
    const f = fixture(); f.load.mockResolvedValueOnce({ version: 2, mode: 'dark' } as unknown as ThemeConfig);
    await Promise.all([f.store.load(), f.store.load()]); expect(f.load).toHaveBeenCalledTimes(1);
    expect(f.store.getSnapshot()).toMatchObject({ ready: false, error: 'Error: 主题配置无效' });
    await f.store.load(); expect(f.store.getSnapshot()).toMatchObject({ ready: true, mode: 'light', error: '' });
  });
  it('retains the previous mode after failed saves and prevents overlapping writes', async () => {
    const f = fixture(); await f.store.load();
    let reject!: (error: Error) => void;
    f.save.mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
    const pending = f.store.save('dark'); await f.store.save('system');
    expect(f.save).toHaveBeenCalledTimes(1); reject(new Error('保存失败')); await pending;
    expect(f.store.getSnapshot()).toMatchObject({ mode: 'light', resolved: 'light', busy: false, error: 'Error: 保存失败' });
    await f.store.save('dark'); expect(f.store.getSnapshot()).toMatchObject({ mode: 'dark', error: '' });
  });
});
