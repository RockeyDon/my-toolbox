import { expect, test, type Page } from '@playwright/test';

async function openSearch(page: Page, text: string) {
  await page.goto('/');
  await page.getByRole('tab', { name: '长文本转换' }).click();
  const editor = page.getByRole('textbox', { name: '文本编辑器' });
  await editor.fill(text);
  await editor.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
  return page.locator('.cm-panel.cm-search');
}

test('search has icon controls and a fixed second replacement row at minimum window size', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 });
  const panel = await openSearch(page, 'needle needle');
  await expect(page.locator('.cm-panels-bottom .cm-search')).toBeVisible();
  await expect(page.locator('.cm-panels-top .cm-search')).toHaveCount(0);
  await expect(panel).toHaveCSS('row-gap', '4px');
  await expect(panel).toHaveCSS('padding-top', '6px');
  await expect(panel).toHaveCSS('padding-bottom', '6px');
  for (const control of await panel.locator('input, button').all()) {
    for (const side of ['top', 'right', 'bottom', 'left']) await expect(control).toHaveCSS(`margin-${side}`, '0px');
  }
  for (const row of await panel.locator('.cm-search-row').all()) {
    await expect(row).toHaveCSS('column-gap', '4px');
    const controls = await row.locator('input, button').all();
    for (let index = 1; index < controls.length; index++) {
      const previous = await controls[index - 1]!.boundingBox();
      const current = await controls[index]!.boundingBox();
      expect(current!.x - previous!.x - previous!.width).toBeCloseTo(4, 1);
    }
  }
  for (const name of ['prev', 'next']) {
    await expect(panel.locator(`[name=${name}]`)).toHaveText('');
    await expect(panel.locator(`[name=${name}] svg`)).toHaveAttribute('stroke-width', '1.8');
  }
  await expect(panel.locator('[name=select]')).toHaveCount(0);
  for (const label of ['大小写敏感', '整词匹配', '正则表达式']) {
    const option = panel.getByRole('button', { name: label, exact: true });
    await expect(option).toHaveAttribute('title', label);
    await expect(option).toHaveAttribute('aria-pressed', 'false');
  }
  const searchBox = await panel.locator('input[name=search]').boundingBox();
  const replaceBox = await panel.locator('input[name=replace]').boundingBox();
  expect(replaceBox!.y).toBeGreaterThanOrEqual(searchBox!.y + searchBox!.height);
  expect(replaceBox!.y - searchBox!.y - searchBox!.height).toBeCloseTo(4, 1);
  const scrollerBox = await page.locator('.cm-scroller').boundingBox();
  expect((await panel.boundingBox())!.y).toBeGreaterThanOrEqual(scrollerBox!.y + scrollerBox!.height);
  for (const name of ['替换', '全部替换']) {
    const button = panel.getByRole('button', { name, exact: true });
    await expect(button).toHaveText(name);
    await expect(button).toBeInViewport();
    expect((await button.boundingBox())!.y).toBe(replaceBox!.y);
  }
  await expect(panel.getByRole('button', { name: '关闭搜索' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('icon toggles control case, whole-word and regular expression matching', async ({ page }) => {
  const panel = await openSearch(page, 'Cat cat scatter cat1');
  const input = panel.locator('input[name=search]');
  await input.fill('cat');
  await expect(page.locator('.cm-searchMatch')).toHaveCount(4);
  await panel.getByRole('button', { name: '大小写敏感', exact: true }).click();
  await expect(page.locator('.cm-searchMatch')).toHaveCount(3);
  await panel.getByRole('button', { name: '整词匹配', exact: true }).click();
  await expect(page.locator('.cm-searchMatch')).toHaveCount(1);
  await panel.getByRole('button', { name: '正则表达式', exact: true }).click();
  await input.fill('cat\\d');
  await expect(page.locator('.cm-searchMatch')).toHaveCount(1);
  await input.press('Enter');
  await expect(page.locator('.cm-searchMatch-selected')).toHaveText('cat1');
  await input.fill('[');
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.cm-searchMatch')).toHaveCount(0);
  await input.fill('cat');
  await input.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: '文本编辑器' })).toBeFocused();
  await page.getByRole('textbox', { name: '文本编辑器' }).press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
  for (const label of ['大小写敏感', '整词匹配', '正则表达式']) {
    await expect(panel.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
  }
});

test('navigation shortcuts and replacement commands retain native search behavior', async ({ page }) => {
  const panel = await openSearch(page, 'cat cat cat');
  const input = panel.locator('input[name=search]');
  await input.fill('cat');
  await input.press('Enter');
  const selectedOffset = async () => (await page.locator('.cm-searchMatch-selected').boundingBox())?.x;
  const firstOffset = await selectedOffset();
  await input.press('Enter');
  const secondOffset = await selectedOffset();
  expect(secondOffset).not.toBe(firstOffset);
  await input.press('Shift+Enter');
  expect(await selectedOffset()).toBe(firstOffset);
  await panel.locator('input[name=replace]').fill('dog');
  await panel.getByRole('button', { name: '替换', exact: true }).click();
  const editor = page.getByRole('textbox', { name: '文本编辑器' });
  await expect(editor).toHaveText('dog cat cat');
  await panel.getByRole('button', { name: '全部替换', exact: true }).click();
  await expect(editor).toHaveText('dog dog dog');
  await panel.getByRole('button', { name: '关闭搜索' }).click();
  await expect(panel).toHaveCount(0);
});
