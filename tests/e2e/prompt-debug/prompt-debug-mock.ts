export function installMock() {
  type Model = { id: string; name: string; baseUrl: string; apiKey: string; model: string; mode: string; selected: boolean };
  const browser = window as unknown as {
    isTauri: boolean;
    __TAURI_INTERNALS__: Record<string, unknown>;
    mockModels: Model[];
    mockRuns: { system: string; user: string; modelId: string }[];
    mockStopped: boolean;
  };
  const callbacks = new Map<number, (event: { index: number; message?: unknown }) => void>();
  let callbackId = 0;
  browser.mockModels = [];
  browser.mockRuns = [];
  browser.mockStopped = false;
  browser.isTauri = true;
  const config = () => ({ version: 1, models: structuredClone(browser.mockModels) });
  browser.__TAURI_INTERNALS__ = {
    invoke: async (name: string, args: Record<string, unknown> = {}) => {

      if (name === 'theme_load') return { version: 1, mode: 'light' };
      if (name === 'theme_save') return args.config;
      if (name === 'pd_load') return config();
      if (name === 'pd_save') {
        const models = structuredClone((args.config as { models: Model[] }).models);
        const selected = Math.max(0, models.findIndex((model) => model.selected));
        browser.mockModels = models.map((model, index) => ({ ...model, selected: index === selected }));
        return config();
      }
      if (name === 'pd_run') {
        const request = args.request as { system: string; user: string; modelId: string };
        browser.mockRuns.push(request);
        const channelId = (args.channel as { id: number }).id;
        let index = 0;
        const send = (message: unknown) => callbacks.get(channelId)?.({ index: index++, message });
        if (request.user === 'fail') {
          setTimeout(() => send({ type: 'error', message: 'HTTP 401：invalid key' }), 10);
        } else if (request.user === 'slow') {
          send({ type: 'delta', text: '部分' });
          const timer = setInterval(() => {
            if (browser.mockStopped) { clearInterval(timer); send({ type: 'stopped', firstTokenMs: 120, totalMs: 900 }); }
          }, 20);
        } else {
          ['你好，', '这是', '流式输出。'].forEach((text, position) => setTimeout(() => send({ type: 'delta', text }), 20 * (position + 1)));
          setTimeout(() => send({ type: 'done', firstTokenMs: 820, totalMs: 3450 }), 120);
        }
        return 'run-1';
      }
      if (name === 'pd_stop') { browser.mockStopped = true; return null; }
      throw new Error(`Unimplemented mock Tauri command: ${name}`);
    },
    transformCallback: (callback: (event: { index: number; message?: unknown }) => void) => {
      callbacks.set(++callbackId, callback); return callbackId;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    runCallback: (id: number, event: { index: number; message?: unknown }) => callbacks.get(id)?.(event),
    convertFileSrc: (path: string) => path,
    metadata: () => ({ currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }),
  };
}
