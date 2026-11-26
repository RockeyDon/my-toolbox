import { expect, test, type Page } from '@playwright/test';

const fields = Object.fromEntries(Array.from({ length: 1800 }, (_, index) => [`field${index}`, `中文😀value-${index}`]));
const array = Array.from({ length: 1600 }, (_, index) => ({ id: index, text: '中文😀value' }));
let nested: unknown = { value: '中文😀' };
for (let depth = 0; depth < 40; depth++) nested = { child: nested };
const samples = {
  fields: JSON.stringify(fields, null, 2),
  array: JSON.stringify(array, null, 2),
  nested: JSON.stringify(Array.from({ length: 100 }, () => nested)),
  longString: JSON.stringify({ text: '中文😀'.repeat(15000) }),
  singleLine: JSON.stringify(array),
};

async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
}

for (const [shape, source] of Object.entries(samples)) {
  test(`JSON performance sample: ${shape}`, async ({ page, browserName }, testInfo) => {
    test.setTimeout(90000);
    await page.goto('/');
    await settle(page);
    const session = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;
    await session?.send('HeapProfiler.collectGarbage');
    const initialHeap = session ? (await session.send('Runtime.getHeapUsage')).usedSize : null;
    let sampledPeak = initialHeap;
    const heap = async () => {
      if (!session) return null;
      const { usedSize } = await session.send('Runtime.getHeapUsage');
      sampledPeak = Math.max(sampledPeak ?? 0, usedSize);
      return usedSize;
    };
    await page.evaluate(() => {
      const tasks: { startTime: number; duration: number }[] = [];
      Object.assign(window, { jsonPerformanceTasks: tasks });
      if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
        new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) tasks.push({ startTime: entry.startTime, duration: entry.duration });
        }).observe({ type: 'longtask' });
      }
    });
    const measurements: Record<string, { milliseconds: number; heap: number | null }> = {};
    const measure = async (name: string, operation: () => Promise<unknown>) => {
      const started = await page.evaluate(() => performance.now());
      await operation();
      await settle(page);
      const ended = await page.evaluate(() => performance.now());
      measurements[name] = { milliseconds: Math.round((ended - started) * 10) / 10, heap: await heap() };
    };
    const editor = page.getByRole('textbox', { name: 'JSON 编辑器' });
    await editor.focus();
    await measure('load', () => editor.evaluate((element, text) => {
      const clipboard = new DataTransfer();
      clipboard.setData('text/plain', text);
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
    }, source));
    await measure('format', () => page.getByRole('button', { name: '格式化', exact: true }).evaluate((button: HTMLButtonElement) => button.click()));
    await expect(page.getByText('已解析', { exact: true })).toBeVisible();
    const totalLines = JSON.stringify(JSON.parse(source), null, 2).split('\n').length;
    const renderedLines = await editor.locator('.cm-line').count();
    if (totalLines > 100) expect(renderedLines).toBeLessThan(totalLines / 2);
    await measure('edit', async () => {
      await editor.press(process.platform === 'darwin' ? 'Meta+Home' : 'Control+Home');
      await editor.press('Space');
    });
    await page.getByRole('button', { name: '格式化', exact: true }).click();
    await expect(page.getByText('已解析', { exact: true })).toBeVisible();
    await page.locator('.cm-scroller').evaluate((scroller) => { scroller.scrollTop = 0; });
    await settle(page);
    await measure('fold', async () => {
      await page.getByRole('button', { name: '全部收起', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
      await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(1);
    });
    await measure('unfold', () => editor.locator('.cm-foldPlaceholder').evaluate((placeholder: HTMLElement) => placeholder.click()));
    const tasks = await page.evaluate(() => Reflect.get(window, 'jsonPerformanceTasks') as { startTime: number; duration: number }[]);
    await session?.send('HeapProfiler.collectGarbage');
    const retainedHeap = session ? (await session.send('Runtime.getHeapUsage')).usedSize : null;
    const result = {
      browserName, shape, sourceUnits: source.length, totalLines, renderedLines, measurements, longTasks: tasks,
      retainedHeapDelta: retainedHeap !== null && initialHeap !== null ? retainedHeap - initialHeap : null,
      sampledPeakHeapDelta: sampledPeak !== null && initialHeap !== null ? sampledPeak - initialHeap : null,
    };
    console.log(`JSON_PERFORMANCE ${JSON.stringify(result)}`);
    await testInfo.attach('json-performance.json', { body: JSON.stringify(result, null, 2), contentType: 'application/json' });
    await session?.detach();
  });
}
