import { describe, expect, it, vi } from 'vitest';
import { createConfigStore } from '../../../../frontend/src/components/settings/config-store';

describe('module configuration store', () => {
  it('deduplicates reads and notifies all subscribers after a save', async () => {
    const read = vi.fn(async () => ({ model: 'old' }));
    const store = createConfigStore(read, async (config) => config);
    const first = vi.fn(); const second = vi.fn();
    store.subscribe(first); const unsubscribe = store.subscribe(second);
    await Promise.all([store.load(), store.load()]);
    expect(read).toHaveBeenCalledTimes(1);
    await store.save({ model: 'new' });
    expect(store.getSnapshot()).toEqual({ config: { model: 'new' }, error: '' });
    expect(first).toHaveBeenCalledTimes(2); expect(second).toHaveBeenCalledTimes(2);
    unsubscribe(); await store.save({ model: 'next' });
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('does not overwrite saved configuration with a stale initial read', async () => {
    let finish!: (config: { model: string }) => void;
    const store = createConfigStore(() => new Promise<{ model: string }>((resolve) => { finish = resolve; }), async (config) => config);
    const loading = store.load(); await store.save({ model: 'saved' });
    finish({ model: 'stale' }); await loading;
    expect(store.getSnapshot().config).toEqual({ model: 'saved' });
  });

  it('surfaces read failures, supports retry, and preserves saved data on write failure', async () => {
    const read = vi.fn<() => Promise<{ model: string }>>().mockRejectedValueOnce(new Error('read failed')).mockResolvedValue({ model: 'old' });
    const store = createConfigStore(read, async () => { throw new Error('save failed'); });
    await expect(store.load()).rejects.toThrow('read failed');
    expect(store.getSnapshot().error).toContain('read failed');
    await store.load();
    await expect(store.save({ model: 'new' })).rejects.toThrow('save failed');
    expect(store.getSnapshot()).toEqual({ config: { model: 'old' }, error: '' });
  });
});
