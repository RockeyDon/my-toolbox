import { expect, test } from '@playwright/test';
import { installMock } from './prompt-debug/prompt-debug-mock';
import { installSearchMock } from './agent-search/agent-search-mock';

test('暗色实际交互截图：搜索回答、来源和过程', async ({ page }, testInfo) => {
  await page.addInitScript(installSearchMock); await page.goto('/');
  await page.getByRole('button', { name: /切换到暗色主题/ }).click();
  await page.getByRole('button', { name: '智能搜索', exact: true }).click();
  await page.getByRole('textbox', { name: '输入问题' }).fill('native-read');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('article', { name: '助手消息' })).toContainText('结论');
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath('search-answer.png') });
  await page.locator('.as-process > summary').click();
  await page.getByText('读取记录', { exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('search-process.png') });
});

test('暗色实际交互截图：Prompt回答、模型表单和下拉选项', async ({ page }, testInfo) => {
  await page.addInitScript(installMock);
  await page.addInitScript(() => {
    (window as unknown as { mockModels: unknown[] }).mockModels.push({ id: 'visual', name: '视觉检查模型',
      baseUrl: 'https://example.com', apiKey: 'test', model: 'test', mode: 'chatCompletions', selected: true });
  });
  await page.goto('/'); await page.getByRole('button', { name: /切换到暗色主题/ }).click();
  await page.getByRole('button', { name: 'Prompt调试', exact: true }).click();
  await page.getByRole('textbox', { name: 'SYSTEM', exact: true }).fill('请解释暗色界面的配色，并给出简短示例。');
  await page.getByRole('textbox', { name: 'USER', exact: true }).fill('检查代码、列表和错误提示');
  await page.getByRole('button', { name: '运行', exact: true }).click();
  await expect(page.getByRole('log', { name: 'ASSISTANT', exact: true })).toHaveText('你好，这是流式输出。');
  await expect(page.getByRole('button', { name: '运行', exact: true })).toBeEnabled();
  await page.screenshot({ path: testInfo.outputPath('prompt-answer.png') });
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: /编辑/ }).click();
  await page.getByRole('combobox', { name: '模式', exact: true }).click();
  await page.screenshot({ path: testInfo.outputPath('model-options.png') });
});
