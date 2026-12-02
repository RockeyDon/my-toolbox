import { useEffect, useSyncExternalStore } from 'react';

export function createConfigStore<Config>(read: () => Promise<Config>, write: (config: Config) => Promise<Config>) {
  let snapshot: { config: Config | null; error: string } = { config: null, error: '' };
  let revision = 0;
  let pending: Promise<Config> | null = null;
  const listeners = new Set<() => void>();
  const publish = (config: Config | null, error = '') => { snapshot = { config, error }; listeners.forEach((listener) => listener()); };
  const load = () => {
    if (pending) return pending;
    const started = revision;
    const request = read().then((config) => { if (started === revision) publish(config); return config; }, (error: unknown) => {
      if (started === revision) publish(snapshot.config, String(error));
      throw error;
    }).finally(() => { if (pending === request) pending = null; });
    pending = request;
    return request;
  };
  const save = async (config: Config) => { const saved = await write(config); revision += 1; publish(saved); return saved; };
  return { load, save, getSnapshot: () => snapshot, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
}

export function useConfigStore<Config>(store: ReturnType<typeof createConfigStore<Config>>) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);
  useEffect(() => { if (!store.getSnapshot().config) void store.load().catch(() => undefined); }, [store]);
  return snapshot;
}
