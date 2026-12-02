import type { PageRecord } from '../../../frontend/src/features/agent-search/types';

export function installSearchMock() {
  type Profile = { baseUrl: string; apiKey: string; model: string; mode: string };
  type Config = { version: number; modelProfile: Profile | null; searchApiKey: string };
  type Official = { entity: string; aliases: string[]; domain: string; evidenceUrl: string; manual: boolean };
  type Request = { requestId: string; text: string; history: { role: string; content: string }[] };
  const browser = window as unknown as { isTauri: boolean; __TAURI_INTERNALS__: Record<string, unknown>; searchRuns: Request[];
    searchExports: string[]; searchUrls: string[]; searchConfig: Config; searchOfficials: Official[]; searchBlacklist: string[]; copied: string };
  browser.isTauri = true; browser.searchRuns = []; browser.searchExports = []; browser.searchUrls = [];
  browser.searchOfficials = []; browser.searchBlacklist = ['csdn.net'];
  browser.searchConfig = { version: 1, modelProfile: { baseUrl: 'https://example.com', apiKey: 'test', model: 'test', mode: 'chatCompletions' }, searchApiKey: 'test' };
  if (window.name === 'no-model') browser.searchConfig.modelProfile = null;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { browser.copied = text; } } });
  const callbacks = new Map<number, (value: unknown) => void>(); let callbackId = 0;
  const pending = new Map<string, (message: unknown) => void>();
  browser.__TAURI_INTERNALS__ = {
    invoke: async (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'theme_load') return { version: 1, mode: 'light' };
      if (name === 'theme_save') return args.config;
      if (name === 'search_load_config') return structuredClone(browser.searchConfig);
      if (name === 'search_save_config') { browser.searchConfig = args.config as Config; return structuredClone(browser.searchConfig); }
      if (name === 'search_list_official') return structuredClone(browser.searchOfficials);
      if (name === 'search_list_blacklist') return [...browser.searchBlacklist];
      if (name === 'search_save_official') {
        const item = args.item as Official;
        browser.searchOfficials = browser.searchOfficials.filter((entry) => entry.entity !== item.entity || entry.domain !== item.domain);
        browser.searchOfficials.push({ ...item, manual: true }); return null;
      }
      if (name === 'search_delete_official') {
        browser.searchOfficials = browser.searchOfficials.filter((item) => item.entity !== args.entity || item.domain !== args.domain); return null;
      }
      if (name === 'search_save_blacklist') { browser.searchBlacklist.push(args.domain as string); return null; }
      if (name === 'search_delete_blacklist') { browser.searchBlacklist = browser.searchBlacklist.filter((item) => item !== args.domain); return null; }
      if (name === 'search_export_markdown') { browser.searchExports.push(args.markdown as string); return true; }
      if (name === 'search_open_url') { browser.searchUrls.push(args.url as string); return null; }
      if (name === 'search_stop') { pending.get(args.requestId as string)?.({ type: 'stopped' }); return null; }
      if (name === 'search_run') {
        const request = args.request as Request; browser.searchRuns.push(structuredClone(request));
        if (request.text === 'invoke-fail') throw new Error('模拟启动失败');
        const channelId = (args.channel as { id: number }).id; let index = 0;
        const send = (message: unknown) => callbacks.get(channelId)?.({ index: index++, message }); pending.set(request.requestId, send);
        send({ type: 'progress', stage: '分析问题' });
        const page: PageRecord = { url: 'https://example.com/docs', title: '示例文档', queries: ['示例查询'], status: '读取成功', purpose: '回答取材',
          official: true, excerpt: '示例摘要', sourceId: 1 };
        if (['native-read', 'fetch-fallback', 'fetch-failed'].includes(request.text)) {
          const native = request.text === 'native-read';
          page.readMethod = native ? 'native_accept' : request.text === 'fetch-fallback' ? 'deepseek' : null;
          page.finalUrl = native ? 'https://example.com/docs.md' : null;
          page.readAttempts = [{ method: 'native_accept', url: page.url, finalUrl: page.finalUrl, statusCode: 200, elapsedMs: 50,
            error: native ? null : '返回 HTML 而非 Markdown 正文' }];
          if (!native) page.readAttempts.push({ method: 'deepseek', url: page.url, finalUrl: null, statusCode: null, elapsedMs: 100,
            error: request.text === 'fetch-failed' ? 'DeepSeek fetch 不可用' : null });
          if (request.text === 'fetch-failed') { page.status = '读取失败'; page.sourceId = null; page.excerpt = '网页读取均失败'; }
        }
        const trace = { startedAt: new Date().toISOString(), requestId: request.requestId, model: 'mock-model',
          protocol: 'chatCompletions', diagnostics: [], search: true, reason: '需要核验本轮问题涉及的外部事实', entity: '示例',
          queries: [{ query: '示例查询', count: 1, error: null }], pages: [page],
          stages: [{ name: '分析问题', elapsedMs: 5 }, { name: '生成回答', elapsedMs: 10 }],
          official: '已确认官方站点', historyCount: request.history.length };
        const direct = request.text === '解释刚才这条命令';
        if (direct) {
          trace.search = false; trace.reason = '只解释已有命令，无需新增外部事实';
          trace.queries = []; trace.pages = []; trace.official = '';
        }
        send({ type: 'trace', trace });
        if (request.text === 'fetch-failed') { setTimeout(() => send({ type: 'error', message: '网页读取均失败' }), 15); return null; }
        if (!direct) send({ type: 'sources', sources: [{ id: 1, title: page.title, url: page.url, date: null, official: true, excerpt: page.excerpt }] });
        if (request.text === 'fail') { setTimeout(() => send({ type: 'error', message: '模拟请求失败' }), 15); return null; }
        send({ type: 'delta', text: request.text === 'slow' ? '部分回答' : direct ? '这是已有命令的解释' : `## 回答：${request.text}\n\n**结论** [1]\n\n|项目|结果|\n|---|---|\n|测试|通过|` });
        if (request.text !== 'slow') setTimeout(() => { send({ type: 'done' }); send({ type: 'delta', text: '不应出现的迟到事件' }); }, 30);
        return null;
      }
      throw new Error(`Unknown mock command: ${name}`);
    },
    transformCallback: (callback: (event: unknown) => void) => { callbacks.set(++callbackId, callback); return callbackId; },
    unregisterCallback: (id: number) => callbacks.delete(id),
    runCallback: (id: number, event: unknown) => callbacks.get(id)?.(event),
    convertFileSrc: (path: string) => path,
    metadata: () => ({ currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }),
  };
}
