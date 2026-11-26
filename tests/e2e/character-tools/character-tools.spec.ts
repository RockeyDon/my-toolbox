import { expect, test, type Page } from '@playwright/test';

async function enter(page: Page, label: string, text: string) {
  const editor = page.getByRole('textbox', { name: label });
  await editor.fill(text);
  return editor;
}

test('JSON lifecycle, Unicode, compact mode and manual edit', async ({ page }, testInfo) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: '压缩', exact: true })).toBeDisabled();
  const editor = await enter(page, 'JSON 编辑器', "{name: '中文😀', values: [true, null, 1,],}");
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await expect(page.getByText('已解析', { exact: true })).toBeVisible();
  await expect(editor).toContainText('"name": "中文😀"');
  await page.screenshot({ path: testInfo.outputPath('json-editor.png') });
  await page.getByRole('button', { name: '压缩', exact: true }).click();
  await expect(editor).toHaveText('{"name":"中文😀","values":[true,null,1]}');
  await page.getByRole('button', { name: '转Unicode', exact: true }).click();
  await expect(editor).toContainText('\\u4e2d\\u6587\\ud83d\\ude00');
  await page.getByRole('button', { name: '转中文', exact: true }).click();
  await expect(editor).toContainText('中文😀');
  await editor.press('End');
  await editor.press('Space');
  await expect(page.getByRole('button', { name: '压缩', exact: true })).toBeDisabled();
  await expect(editor.getByText('"name"', { exact: true })).toHaveCSS('color', 'rgb(65, 76, 114)');
});

test('invalid JSON shows position and keeps transformations disabled', async ({ page }) => {
  await page.goto('/');
  const editor = await enter(page, 'JSON 编辑器', '{a:1,b:@}');
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('第 3 行');
  await expect(editor).toContainText('b: @');
  for (const name of ['压缩', '转Unicode', '转中文']) await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '全部收起', exact: true })).toBeDisabled();
});

test('fold all progressively reveals one JSON level at a time without changing text', async ({ page }) => {
  await page.goto('/');
  const source = { outer: { inner: { value: 1 } }, sibling: [1, 2] };
  const editor = await enter(page, 'JSON 编辑器', JSON.stringify(source));
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  const before = (await editor.locator('.cm-line').allTextContents()).join('\n');
  await page.getByRole('button', { name: '全部收起', exact: true }).click();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(1);
  await expect(editor.locator('.cm-foldPlaceholder')).toContainText('object: 2');
  const rootFold = editor.locator('.cm-foldPlaceholder').first();
  await rootFold.click();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(2);
  const outer = editor.locator('.cm-line').filter({ hasText: '"outer"' });
  const sibling = editor.locator('.cm-line').filter({ hasText: '"sibling"' });
  await expect(outer.locator('.cm-foldPlaceholder')).toContainText('object: 1');
  await expect(sibling.locator('.cm-foldPlaceholder')).toContainText('array: 2');
  const outerBox = await outer.boundingBox();
  const gutter = page.locator('.cm-foldGutter');
  const gutterBox = await gutter.boundingBox();
  if (!outerBox || !gutterBox) throw new Error('Fold gutter or JSON line is not visible');
  await page.mouse.click(gutterBox.x + gutterBox.width / 2, outerBox.y + outerBox.height / 2);
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(2);
  const inner = editor.locator('.cm-line').filter({ hasText: '"inner"' });
  await expect(inner.locator('.cm-foldPlaceholder')).toContainText('object: 1');
  await expect(sibling.locator('.cm-foldPlaceholder')).toContainText('array: 2');
  await outer.click();
  await editor.press(process.platform === 'darwin' ? 'Meta+Alt+[' : 'Control+Shift+[');
  await expect(outer.locator('.cm-foldPlaceholder')).toContainText('object: 1');
  await outer.locator('.cm-foldPlaceholder').click();
  await expect(inner.locator('.cm-foldPlaceholder')).toContainText('object: 1');
  await inner.locator('.cm-foldPlaceholder').click();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(1);
  await sibling.locator('.cm-foldPlaceholder').click();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(0);
  await expect.poll(async () => (await editor.locator('.cm-line').allTextContents()).join('\n')).toBe(before);
  await page.getByRole('button', { name: '全部收起', exact: true }).click();
  await page.getByRole('button', { name: '全部收起', exact: true }).click();
  await editor.locator('.cm-foldPlaceholder').click();
  await expect(outer.locator('.cm-foldPlaceholder')).toContainText('object: 1');
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(0);
  await expect.poll(async () => (await editor.locator('.cm-line').allTextContents()).join('\n')).toBe(before);
});

test('fold summaries show truncated previews without changing JSON', async ({ page }) => {
  await page.goto('/');
  const value = { text: '中文😀abcdefghijklmnopqrstuvwxyz', empty: [], nested: {}, extra: true };
  const editor = await enter(page, 'JSON 编辑器', JSON.stringify(value));
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await page.getByRole('button', { name: '全部收起', exact: true }).click();
  const summary = editor.locator('.cm-foldPlaceholder');
  await expect(summary).toContainText('object: 4');
  await expect(summary).toContainText('str "中文😀');
  await expect(summary).toContainText('"empty": […]');
  await expect(summary).toContainText('"nested": {…}');
  await expect(summary).not.toContainText('"extra"');
  await summary.click();
  await expect.poll(async () => (await editor.locator('.cm-line').allTextContents()).join('\n')).toBe(JSON.stringify(value, null, 2));
});

test('editing or leaving the editor cancels pending collapse and refreshes statistics', async ({ page }) => {
  await page.goto('/');
  const editor = await enter(page, 'JSON 编辑器', '{"outer":{"text":"中文😀"},"items":[1,2]}');
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await page.evaluate(() => {
    const collapse = [...document.querySelectorAll('button')].find((button) => button.textContent === '全部收起')!;
    collapse.click();
    const content = document.querySelector('[aria-label="JSON 编辑器"]') as HTMLElement;
    content.focus();
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', ' ');
    content.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }));
  });
  await expect(page.getByRole('button', { name: '全部收起', exact: true })).toBeDisabled();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(0);
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await page.evaluate(() => {
    [...document.querySelectorAll('button')].find((button) => button.textContent === '全部收起')!.click();
    (document.querySelector('#tab-text') as HTMLButtonElement).click();
  });
  await expect(page.getByRole('textbox', { name: '文本编辑器' })).toBeVisible();
  await page.getByRole('tab', { name: 'JSON格式化' }).click();
  await expect(page.getByRole('button', { name: '全部收起', exact: true })).toBeEnabled();
  await expect(editor.locator('.cm-foldPlaceholder')).toHaveCount(0);
  await enter(page, 'JSON 编辑器', '中文😀\nnext');
  await expect(page.locator('.editor-status')).toContainText('2 行·8 字符');
  await page.getByRole('tab', { name: '长文本转换' }).click();
  await page.getByRole('tab', { name: 'JSON格式化' }).click();
  await expect(editor).toContainText('中文😀');
  await expect(page.locator('.editor-status')).toContainText('2 行·8 字符');
});

test('search panel uses project styling and retains keyboard search', async ({ page }) => {
  await page.goto('/');
  const editor = await enter(page, 'JSON 编辑器', '{"needle": "needle"}');
  await editor.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
  const search = page.locator('.cm-panel.cm-search');
  await expect(search).toBeVisible();
  const input = search.locator('input[name="search"]');
  await input.fill('needle');
  await expect(search.locator('button[name="next"]')).toBeVisible();
  await expect(input).toHaveCSS('border-radius', '6px');
  await search.locator('button[name="close"]').click();
  await expect(search).toHaveCount(0);
});

test('Python dictionaries and lists use multiline JSON across encoding conversions', async ({ page }) => {
  await page.goto('/');
  const editor = await enter(page, 'JSON 编辑器', "[{'name': '中文😀', 'items': [{'enabled': True}, {'value': None}]}, {'enabled': False}]");
  const value = [{ name: '中文😀', items: [{ enabled: true }, { value: null }] }, { enabled: false }];
  const lines = editor.locator('.cm-line');
  const expectPretty = async () => {
    await expect.poll(async () => (await lines.allTextContents()).join('\n')).toBe(JSON.stringify(value, null, 2));
  };
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await expect(page.getByText('已解析', { exact: true })).toBeVisible();
  await expectPretty();
  await page.getByRole('button', { name: '压缩', exact: true }).click();
  await expect(lines).toHaveCount(1);
  await expect(editor).toHaveText(JSON.stringify(value));
  await page.getByRole('button', { name: '转Unicode', exact: true }).click();
  await expect(editor).toContainText('\\u4e2d\\u6587');
  const unicode = (await lines.allTextContents()).join('\n');
  expect(JSON.parse(unicode)).toEqual(value);
  expect(unicode).toContain('\n');
  expect(unicode).not.toMatch(/\[\{|\},\{/);
  await page.getByRole('button', { name: '转中文', exact: true }).click();
  await expectPretty();
  await page.getByRole('button', { name: '压缩', exact: true }).click();
  await page.getByRole('button', { name: '转中文', exact: true }).click();
  await expectPretty();
});

test('tabs retain content and text conversion reports errors without replacing input', async ({ page }) => {
  await page.goto('/');
  await enter(page, 'JSON 编辑器', 'null');
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await page.getByRole('tab', { name: '长文本转换' }).click();
  const text = '第一行\n"第二行"\\path\t😀';
  const editor = await enter(page, '文本编辑器', text);
  await page.getByRole('button', { name: '转义', exact: true }).click();
  await expect(editor).toHaveText(JSON.stringify(text).slice(1, -1));
  await page.getByRole('button', { name: '展示', exact: true }).click();
  await expect(editor).toContainText('第一行');
  await expect(editor).toContainText('"第二行"\\path');
  await page.getByRole('tab', { name: 'JSON格式化' }).click();
  await expect(page.getByRole('textbox', { name: 'JSON 编辑器' })).toHaveText('null');
  await expect(page.getByRole('button', { name: '压缩', exact: true })).toBeEnabled();
  await page.getByRole('tab', { name: '长文本转换' }).click();
  await expect(page.getByRole('textbox', { name: '文本编辑器' })).toContainText('第一行');
  await enter(page, '文本编辑器', String.raw`bad\q`);
  await page.getByRole('button', { name: '展示', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('无法展示');
  await expect(editor).toHaveText(String.raw`bad\q`);
});

test('workspace fits the minimum supported window', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '格式化', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(true);
});
