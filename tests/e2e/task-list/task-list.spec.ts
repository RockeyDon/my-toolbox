import { expect, test, type Page } from '@playwright/test';
import { installTaskMock } from './task-list-mock';
import { expectImeProtected } from '../ime-helpers';

test.beforeEach(async ({ page }) => { await page.addInitScript(installTaskMock); await page.goto('/');
  await page.getByRole('button', { name: '任务清单', exact: true }).click(); });
const card = (page: Page, id: string) => page.locator(`#tl-task-${id}`);
async function expand(page: Page, id = 'b') {
  const title = card(page, id).locator('.tl-task-title');
  if (await title.getAttribute('aria-expanded') !== 'true') await title.click();
}
async function flag(page: Page, name: 'failRecognition' | 'deferRecognition' | 'failLoad', value = true) {
  await page.evaluate(({ name, value }) => { (window as unknown as { taskMock: Record<string, unknown> }).taskMock[name] = value; }, { name, value });
}

test('放弃待办用固定完成时间，清单红色划线并可恢复，时间轴不显示已勾选', async ({ page }) => {
  await expand(page, 'a');
  await page.getByRole('button', { name: '行菜单 验证安装包' }).click();
  await page.getByRole('button', { name: '放弃这一行', exact: true }).click();
  await expect(card(page, 'a')).toContainText('待办 1/1');
  await expect(page.locator('#tl-line-line-1 .tl-line')).toHaveClass(/tl-line-abandoned/);
  await expect(page.locator('#tl-line-line-1 .tl-abandoned')).toHaveCSS('text-decoration-line', 'line-through');
  await page.getByRole('button', { name: '时间轴', exact: true }).click();
  const activity = page.locator('.tl-timeline-row').filter({ hasText: '发布工具箱' }).locator('.tl-activity').first();
  await activity.hover();
  await expect(page.locator('.tl-timeline-tip')).toContainText('验证安装包');
  await expect(page.locator('.tl-timeline-tip')).not.toContainText('已勾选');
  await page.getByRole('button', { name: '清单', exact: true }).click();
  await page.getByRole('button', { name: '行菜单 验证安装包' }).click();
  await page.getByRole('button', { name: '恢复这一行', exact: true }).click();
  await expect(card(page, 'a')).toContainText('待办 0/1');
  await expect(page.locator('#tl-line-line-1 .tl-line')).not.toHaveClass(/tl-line-abandoned/);
});

test('输入法确认不新建、不保存原地编辑、不提交随手写', async ({ page }) => {
  await page.getByRole('button', { name: /新建任务/ }).click();
  const title = page.getByRole('textbox', { name: '任务标题' }); await title.fill('中文任务');
  await expectImeProtected(title, async () => { await expect(title).toBeVisible(); await expect(page.locator('.tl-task-title')).not.toContainText(['中文任务']); });
  await title.press('Enter'); await expect(title).toHaveCount(0);
  await card(page, 'b').locator('.tl-task-title').dblclick();
  const edit = page.getByRole('textbox', { name: '编辑任务标题' }); await edit.fill('中文编辑');
  await expectImeProtected(edit, async () => { await expect(edit).toBeVisible(); }, false);
  await edit.press('Escape'); await expect(edit).toHaveCount(0); await expect(card(page, 'b').locator('.tl-task-title')).toHaveText('整理文档');
  await card(page, 'b').locator('.tl-task-title').dblclick(); await edit.fill('中文编辑'); await edit.press('Enter');
  await expect(card(page, 'b').locator('.tl-task-title')).toHaveText('中文编辑');
  const capture = page.getByRole('textbox', { name: '随手写', exact: true }); await capture.fill('中文随手写');
  await expectImeProtected(capture, async () => { await expect(page.locator('.tl-capture-title')).toHaveCount(0); });
  await capture.press('Shift+Enter'); await expect(capture).toHaveValue('中文随手写\n');
  await capture.press('Enter'); await expect(page.locator('.tl-capture-title')).toBeVisible();
});

test('搜索输入法确认不选择结果，方向键、Enter 和 Escape 保持原行为', async ({ page }) => {
  await page.getByRole('button', { name: /搜索任务和记录/ }).click();
  const dialog = page.getByRole('dialog', { name: '搜索任务和记录' }); const input = dialog.getByRole('textbox');
  await input.fill('[v1]'); await expect(dialog.getByRole('option').first()).toBeVisible();
  await expectImeProtected(input, async () => { await expect(dialog).toBeVisible(); }, false);
  await input.press('ArrowDown'); await expect(dialog.locator('[aria-selected=true]')).toHaveCount(1);
  await input.press('ArrowUp'); await input.press('Enter'); await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: /搜索任务和记录/ }).click(); await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
});

test('新建置顶，写入和勾选保留顺序，拖动才改变顺序', async ({ page }) => {
  await page.getByRole('button', { name: /新建任务/ }).click();
  await page.getByRole('textbox', { name: '任务标题' }).fill('准备演示'); await page.getByRole('textbox', { name: '任务标题' }).press('Enter');
  await expect(page.locator('.tl-list-scroll > .tl-card .tl-task-title')).toHaveText(['准备演示', '发布工具箱', '整理文档']);
  await expand(page); const input = page.getByRole('textbox', { name: '写入 整理文档' });
  await input.fill('补充说明'); await input.press('Enter');
  await expect(page.getByRole('checkbox', { name: '勾选 补充说明', exact: true })).toBeVisible();
  await page.getByRole('checkbox', { name: '勾选 补充说明', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: '取消勾选 补充说明' })).toBeChecked();
  await expect(page.locator('.tl-list-scroll > .tl-card .tl-task-title')).toHaveText(['准备演示', '发布工具箱', '整理文档']);
  await card(page, 'b').getByTitle('拖动排序').dragTo(card(page, 'a'));
  await expect(page.locator('.tl-list-scroll > .tl-card .tl-task-title')).toHaveText(['准备演示', '整理文档', '发布工具箱']);
});

test('识别失败保留已存原文，重新加载失败不会重复提交', async ({ page }) => {
  await flag(page, 'failRecognition'); await expand(page);
  const input = page.getByRole('textbox', { name: '写入 整理文档' }); await input.fill('原文必须保留'); await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('原文已保存'); await expect(card(page, 'b').getByText('原文必须保留', { exact: true })).toBeVisible();
  await expect(input).toHaveValue('');
  await flag(page, 'failLoad'); await input.fill('已经成功保存'); await input.press('Enter');
  await expect(input).toHaveValue(''); await expect(card(page, 'b').getByText('已经成功保存', { exact: true })).toBeVisible();
  await expect(page.getByText(/内容已保存，重新加载失败/)).toBeVisible();
});

test('等待中的识别不会覆盖后来编辑的原文', async ({ page }) => {
  await flag(page, 'deferRecognition'); await expand(page);
  const input = page.getByRole('textbox', { name: '写入 整理文档' }); await input.fill('识别中的原文'); await input.press('Enter');
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { taskMock: { release: unknown } }).taskMock.release)).toBe(true);
  await card(page, 'b').getByText('识别中的原文', { exact: true }).dblclick();
  await page.getByRole('textbox', { name: '编辑任务内容' }).fill('人工修改'); await page.getByRole('textbox', { name: '编辑任务内容' }).press('Enter');
  await page.evaluate(() => (window as unknown as { taskMock: { release: () => void } }).taskMock.release());
  await expect(card(page, 'b').getByText('人工修改', { exact: true })).toBeVisible();
  await expect(card(page, 'b').getByRole('checkbox', { name: /人工修改/ })).toHaveCount(0);
});

test('随手写只在确认后写入，取消和失败保留输入', async ({ page }) => {
  const input = page.getByRole('textbox', { name: '随手写', exact: true }); await input.fill('随手记的一句话');
  await page.getByRole('button', { name: '识别记录', exact: true }).click();
  await expect(page.locator('.tl-capture-title')).toHaveText('「整理文档」');
  await expect(card(page, 'b').getByText('随手记的一句话', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '取消', exact: true }).click(); await expect(input).toHaveValue('随手记的一句话');
  await input.press('Enter'); await page.getByRole('combobox', { name: '换任务' }).click();
  await page.getByRole('option', { name: '发布工具箱', exact: true }).click(); await page.getByRole('button', { name: '确认', exact: true }).click();
  await expect(input).toHaveValue(''); await expect(card(page, 'a').getByText('随手记的一句话', { exact: true })).toBeVisible();
  await flag(page, 'failRecognition'); await input.fill('失败后保留'); await input.press('Enter');
  await expect(page.getByRole('alert')).toContainText('识别失败'); await expect(input).toHaveValue('失败后保留');
});

test('添加等待和记回音共用任务，回音不调用模型', async ({ page }) => {
  await expand(page); await card(page, 'b').getByRole('button', { name: '在等谁', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '在等谁 · 整理文档' });
  await dialog.getByRole('textbox').fill('小王'); await dialog.getByRole('textbox').press('Enter');
  await dialog.getByRole('button', { name: '完成', exact: true }).click();
  await page.getByRole('button', { name: '记回音', exact: true }).click();
  await page.getByPlaceholder('记下 小王 的回音').fill('周五交付'); await page.getByPlaceholder('记下 小王 的回音').press('Enter');
  await expect(card(page, 'b').getByText('周五交付', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { taskMock: { calls: string[] } }).taskMock.calls.filter((c) => c.includes('recognize')))).toEqual([]);
});

test('在等谁按任务分别记回音和结束等待', async ({ page }) => {
  for (const taskId of ['a', 'b']) {
    await expand(page, taskId);
    await card(page, taskId).getByRole('button', { name: '在等谁', exact: true }).click();
    const dialog = page.getByRole('dialog'); await dialog.getByRole('textbox').fill('小王');
    await dialog.getByRole('textbox').press('Enter'); await dialog.getByRole('button', { name: '完成', exact: true }).click();
  }
  const person = page.locator('.tl-person').filter({ hasText: '小王' });
  await expect(person.locator('.tl-person-entry')).toHaveCount(2);
  const taskEntry = person.locator('.tl-person-entry').filter({ hasText: '整理文档' });
  await taskEntry.getByRole('button', { name: '记回音' }).click();
  await taskEntry.getByPlaceholder('记下 小王 的回音').fill('仅整理文档收到回复');
  await taskEntry.getByPlaceholder('记下 小王 的回音').press('Enter');
  await expect(card(page, 'b').getByText('仅整理文档收到回复', { exact: true })).toBeVisible();
  await taskEntry.getByRole('button', { name: '结束等待' }).click();
  await expect(taskEntry).toHaveCount(0);
  await expect(person.locator('.tl-person-entry')).toHaveCount(1);
  const ended = await page.evaluate(() => (window as unknown as { taskMock: { tasks: { id: string; waiting: { until: string | null }[] }[] } })
    .taskMock.tasks.find((task) => task.id === 'b')!.waiting[0]!.until);
  expect(ended).toBeTruthy();
});

test('完成确认、只读归档与撤销', async ({ page }) => {
  await expand(page, 'a'); await card(page, 'a').getByRole('button', { name: '完成', exact: true }).click();
  await page.getByRole('dialog', { name: '完成任务' }).getByRole('button', { name: '仍然完成' }).click();
  await page.getByRole('button', { name: /已完成.*本周/ }).click(); await expand(page, 'a');
  await expect(card(page, 'a').getByText(/内容只读/)).toBeVisible(); await expect(card(page, 'a').getByRole('textbox')).toHaveCount(0);
  await expect(card(page, 'a').getByRole('checkbox')).toBeDisabled();
  await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(page.getByRole('textbox', { name: '写入 发布工具箱' })).toBeVisible();
});

test('放弃任务使用固定完成时间标记并排除本周统计', async ({ page }) => {
  await card(page, 'a').getByRole('button', { name: '任务菜单 发布工具箱' }).click();
  await card(page, 'a').getByRole('button', { name: '放弃任务' }).click();
  const abandoned = await page.evaluate(() => (window as unknown as { taskMock: { tasks: { id: string; status: string; doneAt: string | null }[] } })
    .taskMock.tasks.find((task) => task.id === 'a'));
  expect(abandoned).toMatchObject({ status: 'done', doneAt: '0001-01-01T00:00:00.000Z' });
  await expect(page.getByRole('button', { name: /已完成.*本周 0/ })).toBeVisible();
});

test('搜索特殊字符并定位旧归档，恢复后编辑', async ({ page }) => {
  await page.getByRole('button', { name: /搜索任务和记录/ }).click();
  const dialog = page.getByRole('dialog', { name: '搜索任务和记录' }); await dialog.getByRole('textbox').fill('[v1]');
  await expect(dialog.getByRole('option')).toHaveCount(1); await expect(dialog.locator('mark')).toHaveText('[v1]');
  await dialog.getByRole('textbox').press('Enter'); await expect(dialog).not.toBeVisible();
  await expect(card(page, 'old').getByText(/内容只读/)).toBeVisible();
  await card(page, 'old').getByRole('button', { name: '恢复任务', exact: true }).click();
  await expect(page.getByRole('textbox', { name: '写入 历史归档' })).toBeVisible();
});

test('时间轴翻页和定位，隐藏模块不响应全局快捷键', async ({ page }) => {
  await page.getByRole('button', { name: '时间轴', exact: true }).click();
  const range = page.locator('.tl-timeline-toolbar > strong'); const initial = await range.textContent();
  await page.getByRole('button', { name: '上一时间范围' }).click(); await expect(range).not.toHaveText(initial!);
  await page.getByRole('button', { name: '今天', exact: true }).click(); await expect(range).toHaveText(initial!);
  await page.getByRole('button', { name: /整理文档.*1 行/ }).click(); await expect(page.getByRole('textbox', { name: '写入 整理文档' })).toBeVisible();
  await page.getByRole('button', { name: '字符工具', exact: true }).click(); await page.keyboard.press('Meta+n');
  await page.getByRole('button', { name: '任务清单', exact: true }).click(); await expect(page.getByRole('textbox', { name: '任务标题' })).toHaveCount(0);
});


test('快捷键切换疑问、回答结论、移行与删除撤销', async ({ page }) => {
  await expand(page); const line = page.locator('#tl-line-line-2 .tl-line'); await line.focus(); await line.press('Meta+Shift+3');
  await page.getByRole('button', { name: '回答 接口记录' }).click();
  await page.getByPlaceholder('写下结论，Enter 保存').fill('文档已核对'); await page.getByPlaceholder('写下结论，Enter 保存').press('Enter');
  await expect(card(page, 'b').getByText('→ 文档已核对')).toBeVisible();
  await page.getByRole('button', { name: '行菜单 接口记录' }).click(); await page.getByRole('button', { name: '移到其他任务…' }).click();
  await expect(page.getByRole('combobox', { name: '目标任务', exact: true })).toHaveText('发布工具箱');
  await page.getByRole('button', { name: '移动', exact: true }).click(); await expand(page, 'a');
  await expect(card(page, 'a').getByText('→ 文档已核对')).toBeVisible();
  await card(page, 'b').getByRole('button', { name: '任务菜单 整理文档' }).click(); await page.getByRole('button', { name: '删除任务', exact: true }).click();
  await expect(card(page, 'b')).toHaveCount(0); await page.getByRole('button', { name: '撤销', exact: true }).click(); await expect(card(page, 'b')).toBeVisible();
});

test('最小窗口保留随手写和已完成入口，内容在列表内滚动', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 });
  const capture = await page.locator('.tl-capture').boundingBox(); expect(capture!.y + capture!.height).toBeLessThanOrEqual(540);
  const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  expect(dimensions).toEqual([760, 540]); await expect(page.getByRole('button', { name: /已完成.*本周/ })).toBeInViewport();
});
