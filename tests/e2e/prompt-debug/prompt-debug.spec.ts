import { expect, test, type Page } from '@playwright/test';
import { installMock } from './prompt-debug-mock';

test.beforeEach(async ({ page }) => { await page.addInitScript(installMock); });

async function open(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Prompt调试' }).click();
}

async function addModel(page: Page, name: string, mode = 'ChatCompletions') {
  const list = page.getByRole('dialog', { name: '设置', exact: true });
  if (await list.getByRole('button', { name: '添加模型' }).isVisible()) await list.getByRole('button', { name: '添加模型' }).click();
  const dialog = list;
  await dialog.getByLabel('名称').fill(name);
  await dialog.getByLabel('BASE_URL').fill('https://api.example.com/v1');
  await dialog.getByLabel('API Key', { exact: true }).fill('sk-test');
  await dialog.getByLabel('Model').fill('demo-model');
  await dialog.getByRole('combobox', { name: '模式' }).click();
  await page.getByRole('option', { name: mode }).click();
  await expect(dialog.getByRole('combobox', { name: '模式' })).toHaveText(mode);
  await dialog.getByRole('button', { name: '完成编辑', exact: true }).click();
  await expect(list.getByText(name, { exact: true })).toBeVisible();
}

test('run is disabled until a model is configured and USER is filled', async ({ page }) => {
  await open(page);
  const run = page.getByRole('button', { name: '运行' });
  await expect(run).toBeDisabled();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置', exact: true });
  const key = dialog.getByLabel('API Key', { exact: true });
  await expect(key).toHaveAttribute('type', 'password');
  await dialog.getByRole('button', { name: '显示 API Key' }).click();
  await expect(key).toHaveAttribute('type', 'text');
  await dialog.getByRole('button', { name: '隐藏 API Key' }).click();
  await expect(key).toHaveAttribute('type', 'password');
  await addModel(page, '模型 A');
  await addModel(page, '模型 B', 'Messages');
  const list = page.getByRole('dialog', { name: '设置', exact: true });
  await expect(list.getByRole('radio', { name: /模型 A/ })).toBeChecked();
  await list.getByText('模型 B', { exact: true }).click();
  await expect(list.getByRole('radio', { name: /模型 B/ })).toBeChecked();
  await expect(list.getByRole('radio', { name: /模型 A/ })).not.toBeChecked();
  await list.getByRole('button', { name: '保存', exact: true }).click();
  await expect(run).toBeDisabled();
  await page.getByRole('textbox', { name: 'USER' }).fill('你好');
  await expect(run).toBeEnabled();
  await expect.poll(() => page.evaluate(() => (window as unknown as { mockModels: { name: string; selected: boolean }[] })
    .mockModels.find((model) => model.selected)?.name)).toBe('模型 B');
});

test('streams the answer into ASSISTANT and shows timings', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await addModel(page, '模型 A', 'Responses');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('textbox', { name: 'SYSTEM' }).fill('你是助手');
  await page.getByRole('textbox', { name: 'USER' }).fill('打个招呼');
  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('log', { name: 'ASSISTANT' })).toHaveText('你好，这是流式输出。');
  await expect(page.getByLabel('耗时')).toHaveText('0.82s→3.45s');
  await expect(page.getByRole('button', { name: '运行' })).toBeEnabled();
  const runs = await page.evaluate(() => (window as unknown as { mockRuns: unknown[] }).mockRuns);
  expect(runs).toEqual([expect.objectContaining({ system: '你是助手', user: '打个招呼' })]);
});

test('stop keeps partial output and errors are shown', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await addModel(page, '模型 A');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await page.getByRole('textbox', { name: 'USER' }).fill('slow');
  await expect(page.getByRole('button', { name: '运行' })).toHaveCSS('width', '64px');
  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('log', { name: 'ASSISTANT' })).toContainText('部分');
  await expect(page.getByRole('button', { name: '停止' })).toHaveCSS('width', '64px');
  await page.getByRole('button', { name: '停止' }).click();
  await expect(page.getByLabel('耗时')).toHaveText('已停止0.12s→0.90s');
  await expect(page.getByRole('log', { name: 'ASSISTANT' })).toContainText('部分');
  await page.getByRole('textbox', { name: 'USER' }).fill('fail');
  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.getByRole('alert')).toHaveText('HTTP 401：invalid key');
});

test('mode dropdown uses the product select and supports keyboard', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '设置', exact: true });
  const mode = dialog.getByRole('combobox', { name: '模式' });
  await expect(dialog.locator('select')).toHaveCount(0);
  await mode.click();
  await expect(page.getByRole('option', { name: 'ChatCompletions' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await mode.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(mode).toHaveText('Responses');
});
