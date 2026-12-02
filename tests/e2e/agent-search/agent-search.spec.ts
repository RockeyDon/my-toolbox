import { expect, test, type Page } from '@playwright/test';
import { installSearchMock } from './agent-search-mock';
import { expectImeProtected } from '../ime-helpers';

test.beforeEach(async ({ page }) => {
  await page.addInitScript(installSearchMock); await page.goto('/');
  await page.getByRole('button', { name: '智能搜索', exact: true }).click();
});
async function send(page: Page, text: string) {
  await page.getByRole('textbox', { name: '输入问题' }).fill(text);
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
}
const users = (page: Page) => page.getByRole('article', { name: '用户消息' });
const assistants = (page: Page) => page.getByRole('article', { name: '助手消息' });

test('输入法确认不发送，普通 Enter 发送且 Shift+Enter 换行', async ({ page }) => {
  const input = page.getByRole('textbox', { name: '输入问题' });
  await input.fill('中文问题');
  await expectImeProtected(input, async () => { await expect(users(page)).toHaveCount(0); await expect(input).toHaveValue('中文问题'); });
  await input.press('Shift+Enter'); await expect(input).toHaveValue('中文问题\n');
  await input.press('Enter'); await expect(users(page)).toContainText('中文问题');
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
  await users(page).getByRole('button', { name: '修改', exact: true }).click();
  const edit = page.getByRole('textbox', { name: '修改消息' }); await edit.fill('修改后的中文');
  await expectImeProtected(edit, async () => { await expect(edit).toBeVisible(); await expect(users(page)).toHaveCount(1); });
  await edit.press('Shift+Enter'); await expect(edit).toHaveValue('修改后的中文\n');
  await page.getByRole('button', { name: '发送修改', exact: true }).click();
  await expect(edit).toHaveCount(0); await expect(users(page)).toContainText('修改后的中文');
});

for (const [request, summary] of [['native-read', '原生读取成功'], ['fetch-fallback', '原生失败后 DeepSeek 成功'], ['fetch-failed', '原生与 DeepSeek 均失败']]) {
  test(`网页读取诊断与导出：${summary}`, async ({ page }) => {
    await send(page, request!);
    await page.locator('.as-process > summary').click();
    await expect(page.locator('.as-process')).toContainText(summary!);
    await page.getByText('读取记录', { exact: true }).click();
    await expect(page.locator('.as-process')).toContainText('原生 Markdown 请求');
    if (request !== 'native-read') await expect(page.locator('.as-process')).toContainText('返回 HTML 而非 Markdown 正文');
    if (request === 'fetch-failed') {
      await expect(page.getByRole('alert')).toContainText('网页读取均失败');
      await expect(page.getByRole('button', { name: '定位来源 1', exact: true })).toHaveCount(0);
    }
    await page.getByRole('button', { name: '导出对话' }).click();
    const exported = await page.evaluate(() => (window as unknown as { searchExports: string[] }).searchExports.at(-1));
    expect(exported).toContain(`读取结果：${summary}`);
    expect(exported).toContain('HTTP 200');
  });
}

test('多轮历史、分支切换和删除不影响后代', async ({ page }) => {
  await send(page, '第一问'); await send(page, '第二问');
  const runs = await page.evaluate(() => (window as unknown as { searchRuns: { history: unknown[] }[] }).searchRuns);
  expect(runs[1]!.history).toHaveLength(2);
  await users(page).first().hover(); await users(page).first().getByRole('button', { name: '修改' }).click();
  await page.getByRole('textbox', { name: '修改消息' }).fill('修改第一问');
  await page.getByRole('button', { name: '发送修改' }).click();
  await expect(assistants(page)).toHaveCount(1); await expect(assistants(page).first()).toContainText('回答：修改第一问');
  await page.getByRole('button', { name: '上一个分支' }).click(); await expect(users(page)).toHaveCount(2);
  await users(page).first().hover(); await users(page).first().getByRole('button', { name: '删除' }).click();
  await expect(users(page)).toHaveCount(1); await expect(assistants(page)).toHaveCount(2);
  await page.getByRole('button', { name: '下一个分支' }).click(); await expect(users(page)).toHaveCount(1);
  await expect(users(page).first()).toContainText('修改第一问');
});

test('开始新对话会清理当前对话并从空历史开始', async ({ page }) => {
  await send(page, '旧对话');
  await expect(users(page)).toHaveCount(1);
  await page.getByRole('textbox', { name: '输入问题' }).fill('准备发送的问题');
  await page.getByRole('button', { name: '开始新对话' }).click();
  await expect(users(page)).toHaveCount(0);
  await expect(assistants(page)).toHaveCount(0);
  await expect(page.getByText('输入问题，开始一次有来源的检索')).toBeVisible();
  await expect(page.getByRole('textbox', { name: '输入问题' })).toHaveValue('准备发送的问题');

  await page.getByRole('button', { name: '发送', exact: true }).click();
  const runs = await page.evaluate(() => (window as unknown as { searchRuns: { history: unknown[] }[] }).searchRuns);
  expect(runs.at(-1)?.history).toHaveLength(0);
  await expect(users(page)).toContainText('准备发送的问题');
});

test('搜索过程表格、来源跳转、Markdown 和当前分支导出', async ({ page }, testInfo) => {
  await send(page, '测试问题'); await expect(assistants(page).getByRole('heading', { name: '回答：测试问题' })).toBeVisible();
  await expect(assistants(page).getByRole('table')).toHaveCount(1);
  await page.getByRole('button', { name: '定位来源 1', exact: true }).click();
  await expect(page.locator('.as-process')).toHaveAttribute('open', '');
  await expect(page.locator('.as-process tbody tr')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('search-interface.png'), fullPage: true });
  await page.locator('.as-process').getByRole('button', { name: '[1] 示例文档' }).click();
  expect(await page.evaluate(() => (window as unknown as { searchUrls: string[] }).searchUrls)).toEqual(['https://example.com/docs']);
  await page.locator('.as-process summary').click();
  await page.getByRole('button', { name: '导出对话' }).click();
  const exported = await page.evaluate(() => (window as unknown as { searchExports: string[] }).searchExports[0]);
  expect(exported).toContain('示例摘要'); expect(exported).toContain('示例查询'); expect(exported).toContain('## 用户');
});

test('运行中可导出当前请求和已有回答快照', async ({ page }) => {
  await page.getByRole('textbox', { name: '输入问题' }).fill('slow');
  await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(assistants(page)).toContainText('部分回答');
  await page.getByRole('button', { name: '导出对话' }).click();
  const exported = await page.evaluate(() => (window as unknown as { searchExports: string[] }).searchExports.at(-1));
  expect(exported).toContain('运行中');
  expect(exported).toContain('请求标识：');
  expect(exported).toContain('模型：test');
  await page.getByRole('button', { name: '停止' }).click();
  await expect(assistants(page)).toContainText('已停止');
});

test('多选复制删除、工具切换保留内存', async ({ page }, testInfo) => {
  await send(page, '第一问'); await send(page, '第二问');
  await expect(page.getByRole('button', { name: '多选', exact: true })).toHaveCount(0);
  await page.locator('.as-chat').evaluate((element) => { element.scrollTop = 0; });
  const chat = (await page.locator('.as-chat').boundingBox())!;
  const first = (await users(page).first().boundingBox())!; const answer = (await assistants(page).first().boundingBox())!;
  await page.mouse.move(chat.x + 8, first.y + 3); await page.mouse.down();
  await page.mouse.move(chat.x + chat.width - 12, answer.y + answer.height - 3, { steps: 12 });
  await expect(page.locator('.as-marquee')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('marquee-selection.png') }); await page.mouse.up();
  await expect(page.locator('.as-marquee')).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: '消息多选' })).toContainText('已选 2 条');
  await page.getByRole('button', { name: '复制选中' }).click();
  const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied);
  expect(copied).toContain('## 用户\n\n第一问'); expect(copied).toContain('## 助手');
  await page.getByRole('button', { name: '删除选中' }).click(); await expect(users(page)).toHaveCount(1);
  await page.getByRole('button', { name: '字符工具', exact: true }).click();
  await page.getByRole('button', { name: '智能搜索', exact: true }).click(); await expect(users(page)).toHaveCount(1);
  await page.reload(); await page.getByRole('button', { name: '智能搜索', exact: true }).click(); await expect(users(page)).toHaveCount(0);
});

test('停止、错误与后续历史隔离', async ({ page }) => {
  await page.getByRole('textbox', { name: '输入问题' }).fill('slow'); await page.getByRole('button', { name: '发送', exact: true }).click();
  await expect(assistants(page)).toContainText('部分回答'); await expect(assistants(page).getByRole('button', { name: '选择消息' })).toBeDisabled();
  await page.getByRole('button', { name: '停止' }).click(); await expect(assistants(page)).toContainText('已停止');
  await send(page, 'fail'); await expect(page.getByRole('alert')).toContainText('模拟请求失败');
  await send(page, '继续');
  const history = await page.evaluate(() => (window as unknown as { searchRuns: { history: { role: string }[] }[] }).searchRuns.at(-1)!.history);
  expect(history.map((message) => message.role)).toEqual(['user', 'user']);
});

test('模型、官方站点和黑名单设置', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('搜索 API Key').fill('new-key'); await dialog.getByLabel('Model').fill('new-model');
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '设置', exact: true }).click(); await dialog.getByRole('tab', { name: '官方站点' }).click();
  await dialog.getByRole('button', { name: '添加站点', exact: true }).click();
  await expect(dialog.getByLabel('证据链接')).toHaveCount(0);
  await dialog.getByLabel('实体名称').fill('示例'); await dialog.getByLabel('官方域名').fill('example.com');
  await dialog.getByRole('button', { name: '完成编辑' }).click();
  await expect(dialog.locator('.as-rule')).toHaveCount(1);
  await page.screenshot({ path: testInfo.outputPath('official-settings.png') });
  await dialog.getByRole('tab', { name: '黑名单' }).click(); await dialog.getByLabel('屏蔽域名').fill('blocked.example');
  await dialog.getByRole('button', { name: '添加域名' }).click(); await expect(dialog.locator('.as-rule')).toHaveCount(2);
  await page.screenshot({ path: testInfo.outputPath('blacklist-settings.png') });
  await dialog.locator('.as-rule').filter({ hasText: 'blocked.example' }).getByRole('button', { name: '删除 blocked.example' }).click();
  await expect(dialog.locator('.as-rule')).toHaveCount(1);
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { searchOfficials: unknown[] }).searchOfficials)).toHaveLength(1);
});

test('最小窗口可阅读和操作，纯文本输入不注入 HTML', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 }); await send(page, '<img src=x onerror=alert(1)>');
  await expect(page.locator('.agent-search img')).toHaveCount(0);
  const composer = await page.locator('.as-composer').boundingBox();
  expect(composer!.y + composer!.height).toBeLessThanOrEqual(540);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(760);
});

test('无模型禁止发送、取消编辑保留分支、启动失败可以继续发送', async ({ page }) => {
  await page.evaluate(() => { window.name = 'no-model'; });
  await page.reload(); await page.getByRole('button', { name: '智能搜索', exact: true }).click();
  await page.getByRole('textbox', { name: '输入问题' }).fill('测试');
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = page.getByRole('dialog');
  await dialog.getByLabel('BASE_URL').fill('https://example.com'); await dialog.getByLabel('API Key', { exact: true }).fill('test');
  await dialog.getByLabel('Model').fill('test'); await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await send(page, '问题'); await users(page).first().hover();
  await users(page).first().getByRole('button', { name: '修改' }).click();
  await page.getByRole('textbox', { name: '修改消息' }).fill('不保存的修改');
  await page.getByRole('button', { name: '取消修改', exact: true }).click();
  await expect(users(page).first()).toContainText('问题'); await expect(page.getByLabel('对话分支')).toHaveCount(0);
  await send(page, 'invoke-fail'); await expect(page.getByRole('alert')).toContainText('模拟启动失败');
  await send(page, '恢复'); await expect(assistants(page).last()).toContainText('回答：恢复');
  await expect(page.getByText('不应出现的迟到事件')).toHaveCount(0);
});


test('编辑保持气泡尺寸，复制提示悬浮且自动消失', async ({ page }, testInfo) => {
  await send(page, '这是一条用于验证编辑尺寸的消息');
  const message = users(page).first(); const before = (await message.boundingBox())!;
  await message.hover(); await message.getByRole('button', { name: '修改', exact: true }).click();
  const editing = (await message.boundingBox())!;
  await page.screenshot({ path: testInfo.outputPath('edit-message.png') });
  expect(Math.abs(editing.width - before.width)).toBeLessThan(2); expect(Math.abs(editing.height - before.height)).toBeLessThan(2);
  await page.getByRole('button', { name: '取消修改' }).click();
  const composer = (await page.locator('.as-composer').boundingBox())!;
  await message.hover(); await message.getByRole('button', { name: '复制', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('已复制');
  expect((await page.locator('.as-composer').boundingBox())!.y).toBe(composer.y);
  await expect(page.getByRole('status')).toHaveCount(0);
  const sendButton = page.getByRole('button', { name: '发送', exact: true });
  await expect(sendButton.locator('svg')).toHaveCount(1); await expect(sendButton).toHaveText('');
});


test('拖框滚动选择，Esc 取消，气泡文字保留原生选择', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  for (let index = 0; index < 5; index++) await send(page, `问题 ${index}`);
  const chat = page.locator('.as-chat'); await chat.evaluate((element) => { element.scrollTop = 0; });
  const bounds = (await chat.boundingBox())!;
  await page.mouse.move(bounds.x + 7, bounds.y + 8); await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width - 15, bounds.y + bounds.height - 5, { steps: 12 });
  await expect(page.locator('.as-marquee')).toBeVisible();
  await expect.poll(() => chat.evaluate((element) => element.scrollTop)).toBeGreaterThan(60);
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(page.getByRole('toolbar', { name: '消息多选' })).toHaveCount(0); await expect(page.locator('.as-marquee')).toHaveCount(0);
  await chat.evaluate((element) => { element.scrollTop = 0; });
  const text = users(page).first().locator('.as-user-text'); const rect = (await text.boundingBox())!;
  await page.mouse.move(rect.x + 2, rect.y + rect.height / 2); await page.mouse.down();
  await page.mouse.move(rect.x + rect.width - 2, rect.y + rect.height / 2, { steps: 8 }); await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toContain('问题');
  await expect(page.getByRole('toolbar', { name: '消息多选' })).toHaveCount(0);
});

test('短消息操作栏不折行，历史编辑由短变长可重新撑开', async ({ page }) => {
  await send(page, '原始问题需要保留足够长度以验证反复编辑');
  await users(page).first().hover(); await users(page).first().getByRole('button', { name: '修改', exact: true }).click();
  await page.getByRole('textbox', { name: '修改消息' }).fill('短');
  await page.getByRole('button', { name: '发送修改' }).click();
  await expect(page.getByRole('button', { name: '停止', exact: true })).toHaveCount(0);
  const message = users(page).first(); await message.hover(); const shortWidth = (await message.boundingBox())!.width;
  const tools = message.locator('.as-message-tools');
  expect((await tools.boundingBox())!.width).toBeGreaterThan(shortWidth);
  for (const name of ['复制', '修改', '删除']) expect((await tools.getByRole('button', { name, exact: true }).boundingBox())!.height).toBeLessThan(36);
  await message.getByRole('button', { name: '修改', exact: true }).click();
  const input = page.getByRole('textbox', { name: '修改消息' });
  await input.fill('这次输入一段更长的内容，编辑中的气泡应该随着文字横向展开，而不是永远被锁定在一个字的宽度');
  expect((await message.boundingBox())!.width).toBeGreaterThan(shortWidth + 120);
  await expect(input).toHaveJSProperty('scrollHeight', await input.evaluate((element) => element.clientHeight));
  await page.getByRole('button', { name: '发送修改' }).click();
  await expect(users(page).first()).toContainText('这次输入一段更长的内容');
  expect((await users(page).first().boundingBox())!.width).toBeGreaterThan(shortWidth + 120);
});


test('多轮分别展示检索与直接回答的判断理由并导出', async ({ page }) => {
  await send(page, '安装 Docker');
  await send(page, '解释刚才这条命令');
  const processes = page.locator('.as-process');
  await processes.first().locator('summary').first().click();
  await expect(processes.first()).toContainText('本轮联网检索');
  await expect(processes.first()).toContainText('判断理由：需要核验本轮问题涉及的外部事实');
  await processes.last().locator('summary').first().click();
  await expect(processes.last()).toContainText('本轮直接回答');
  await expect(processes.last()).toContainText('判断理由：只解释已有命令，无需新增外部事实');
  await expect(processes.last()).toContainText('携带 2 条历史消息');
  await expect(processes.last().locator('tbody tr')).toHaveCount(0);
  await page.getByRole('button', { name: '导出对话' }).click();
  const exported = await page.evaluate(() => (window as unknown as { searchExports: string[] }).searchExports.at(-1));
  expect(exported).toContain('本轮联网检索');
  expect(exported).toContain('本轮直接回答');
  expect(exported).toContain('判断理由：只解释已有命令，无需新增外部事实');
});
