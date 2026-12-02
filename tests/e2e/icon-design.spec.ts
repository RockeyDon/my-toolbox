import { expect, test, type Locator } from '@playwright/test';
import { installSearchMock } from './agent-search/agent-search-mock';
import { installTaskMock } from './task-list/task-list-mock';
import { installMock as installPromptMock } from './prompt-debug/prompt-debug-mock';
import { iconPaths } from '../../frontend/src/components/icon-paths';

async function iconButton(button: Locator, size = 32, width = size) {
  await expect(button).toHaveText('');
  await expect(button).toHaveCSS('width', `${width}px`);
  await expect(button).toHaveCSS('height', `${size}px`);
  await expect(button).toHaveCSS('border-top-width', '0px');
  await expect(button.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await expect(button.locator('svg')).toHaveAttribute('stroke-width', '1.8');
  await expect(button).toHaveAttribute('title', /.+/);
}

test('搜索工具栏和消息操作统一规格，发送停止保持同一尺寸', async ({ page }, testInfo) => {
  await page.addInitScript(installSearchMock);
  await page.goto('/');
  await page.getByRole('button', { name: '智能搜索', exact: true }).click();
  for (const name of ['开始新对话', '导出对话']) await iconButton(page.getByRole('button', { name, exact: true }));
  await expect(page.getByRole('button', { name: '导出对话' }).locator('path').first()).toHaveAttribute('d', iconPaths.export[0]);
  const settings = page.getByRole('button', { name: '设置', exact: true });
  await page.keyboard.press('Tab');
  await settings.focus(); await expect(settings).toBeFocused(); await expect(settings).toHaveCSS('outline-style', 'solid');
  await page.getByRole('textbox', { name: '输入问题' }).fill('slow');
  const send = page.getByRole('button', { name: '发送', exact: true });
  await iconButton(send);
  await expect(send.locator('path').first()).toHaveAttribute('d', iconPaths.send[0]);
  await send.click();
  const stop = page.getByRole('button', { name: '停止', exact: true });
  await iconButton(stop);
  await expect(stop.locator('path')).toHaveAttribute('d', iconPaths.stop[0]);
  await stop.click();
  const message = page.getByRole('article', { name: '用户消息' });
  await message.hover();
  for (const name of ['复制', '修改', '删除', '选择消息']) await iconButton(message.getByRole('button', { name, exact: true }), 28);
  for (const width of [760, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(settings).toBeInViewport();
    await testInfo.attach(`search-${width}`, { body: await page.screenshot({ path: testInfo.outputPath(`search-${width}.png`) }), contentType: 'image/png' });
  }
});

test('Prompt 运行和复制为纯图标，显隐按钮不提交表单', async ({ page }, testInfo) => {
  await page.addInitScript(installPromptMock);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => undefined } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Prompt调试', exact: true }).click();
  await iconButton(page.getByRole('button', { name: '运行', exact: true }), 32, 64);
  await expect(page.getByRole('button', { name: '运行', exact: true })).toBeDisabled();
  await page.getByRole('textbox', { name: 'SYSTEM', exact: true }).fill('复制测试');
  const copy = page.locator('.pd-system').getByRole('button', { name: '复制' });
  await iconButton(copy, 28); await copy.click();
  await expect(copy).toHaveAttribute('title', '已复制');
  await expect(page.locator('.pd-system').getByRole('status')).toHaveText('已复制');
  await expect(copy).toHaveAttribute('title', '复制');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  const reveal = page.getByRole('button', { name: '显示 API Key' });
  await iconButton(reveal); await reveal.click();
  await expect(page.getByRole('button', { name: '隐藏 API Key' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog')).toBeVisible();
  await testInfo.attach('model-icons', { body: await page.screenshot({ path: testInfo.outputPath('model-icons.png') }), contentType: 'image/png' });
});

test('任务保存与消息发送区分，清单与时间轴复用同一任务图形', async ({ page }, testInfo) => {
  await page.addInitScript(installTaskMock);
  await page.goto('/');
  await page.getByRole('button', { name: '任务清单', exact: true }).click();
  const capture = page.getByRole('button', { name: '识别记录', exact: true });
  await iconButton(capture);
  await expect(capture.locator('path').first()).toHaveAttribute('d', iconPaths.plus[0]);
  const task = page.locator('#tl-task-a');
  if (await task.locator('.tl-task-title').getAttribute('aria-expanded') !== 'true') await task.locator('.tl-task-title').click();
  const todo = task.getByRole('checkbox');
  await expect(todo.locator('path')).toHaveAttribute('d', iconPaths.todo[0]);
  await todo.click();
  await expect(todo.locator('path')).toHaveAttribute('d', iconPaths.check[0]);
  await iconButton(task.getByRole('button', { name: '保存输入' }), 28);
  await expect(task.getByRole('button', { name: '保存输入' }).locator('path')).toHaveAttribute('d', iconPaths.plus[0]);
  const search = page.getByRole('button', { name: '搜索任务和记录', exact: true });
  await search.focus();
  await search.press('Enter');
  const dialog = page.getByRole('dialog', { name: '搜索任务和记录' });
  await iconButton(dialog.getByRole('button', { name: '关闭搜索' }), 28);
  await dialog.getByRole('button', { name: '关闭搜索' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(search).toBeFocused();
  await page.getByRole('button', { name: '时间轴', exact: true }).click();
  const activity = page.locator('.tl-activity.closed').first();
  await expect(activity.locator('path')).toHaveAttribute('d', iconPaths.check[0]);
  await expect(activity).toHaveCSS('border-radius', '50%');
  await activity.scrollIntoViewIfNeeded();
  await testInfo.attach('timeline-icons', { body: await page.screenshot({ path: testInfo.outputPath('timeline-icons.png') }), contentType: 'image/png' });
});

test('字符工具保留文字操作组，编辑器搜索使用统一图标', async ({ page }, testInfo) => {
  await page.goto('/');
  for (const name of ['格式化', '全部收起', '压缩', '转Unicode', '转中文']) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveText(name);
  }
  await page.locator('.cm-content').click();
  await page.keyboard.press('ControlOrMeta+f');
  for (const name of ['上一个匹配项', '下一个匹配项', '关闭搜索']) await iconButton(page.getByRole('button', { name }), 28);
  await expect(page.getByRole('button', { name: '正则表达式' })).toHaveText('.*');
  await page.setViewportSize({ width: 760, height: 800 });
  await expect(page.getByRole('button', { name: '关闭搜索' })).toBeInViewport();
  await testInfo.attach('editor-icons', { body: await page.screenshot({ path: testInfo.outputPath('editor-icons.png') }), contentType: 'image/png' });
});
