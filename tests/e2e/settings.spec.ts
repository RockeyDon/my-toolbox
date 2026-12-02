import { expect, test, type Page } from '@playwright/test';
import { iconPaths } from '../../frontend/src/components/icon-paths';
import { expectImeProtected } from './ime-helpers';

function installSettingsMock() {
  const browser = window as unknown as { isTauri: boolean; __TAURI_INTERNALS__: Record<string, unknown>;
    settingsCalls: string[]; failSettingsSave: boolean; slowSettingsSave: boolean };
  browser.isTauri = true; browser.settingsCalls = []; browser.failSettingsSave = false; browser.slowSettingsSave = false;
  let prompt = { version: 1, models: [] as unknown[] };
  let tasks = { version: 1, modelProfile: null as unknown };
  let search = { version: 1, modelProfile: null as unknown, searchApiKey: '' };
  let officials: { entity: string; domain: string }[] = [];
  let blacklist: string[] = [];
  browser.__TAURI_INTERNALS__ = {
    invoke: async (name: string, args: { config?: unknown; item?: { entity: string; domain: string }; entity?: string; domain?: string }) => {
      if (name === 'theme_load') return { version: 1, mode: 'light' };
      if (name === 'theme_save') return args.config;
      browser.settingsCalls.push(name);
      if (name === 'pd_load') return structuredClone(prompt);
      if (name === 'tl_load_config') return structuredClone(tasks);
      if (name === 'search_load_config') return structuredClone(search);
      if (name === 'tl_load') return [];
      if (name === 'search_list_official') return structuredClone(officials);
      if (name === 'search_list_blacklist') return [...blacklist];
      if (name.includes('save') || name.includes('delete')) {
        if (browser.slowSettingsSave) await new Promise((resolve) => setTimeout(resolve, 800));
        if (browser.failSettingsSave) throw new Error('模拟保存失败');
        if (name === 'pd_save') prompt = structuredClone(args.config) as typeof prompt;
        if (name === 'tl_save_config') tasks = structuredClone(args.config) as typeof tasks;
        if (name === 'search_save_config') search = structuredClone(args.config) as typeof search;
        if (name === 'search_save_official') {
          officials = officials.filter((entry) => entry.entity !== args.item!.entity || entry.domain !== args.item!.domain);
          officials.push(structuredClone(args.item!));
        }
        if (name === 'search_delete_official') officials = officials.filter((entry) => entry.entity !== args.entity || entry.domain !== args.domain);
        if (name === 'search_save_blacklist') blacklist = [...new Set([...blacklist, args.domain!])];
        if (name === 'search_delete_blacklist') blacklist = blacklist.filter((entry) => entry !== args.domain);
        return structuredClone(args.config ?? null);
      }
      throw new Error(`Unexpected command: ${name}`);
    },
  };
}

test.beforeEach(async ({ page }) => { await page.addInitScript(installSettingsMock); await page.goto('/'); });
const dialogFor = (page: Page) => page.getByRole('dialog', { name: '设置', exact: true });
const activePanel = (page: Page) => dialogFor(page).locator('.settings-panel:visible');
const writes = (page: Page) => page.evaluate(() => (window as unknown as { settingsCalls: string[] }).settingsCalls.filter((name) => /save|delete/.test(name)));
async function category(page: Page, name: string) { await dialogFor(page).getByRole('navigation', { name: '设置分类' }).getByRole('button', { name, exact: true }).click(); }
async function fillModel(page: Page) {
  const dialog = activePanel(page);
  await dialog.getByLabel('BASE_URL').fill('https://example.com/v1');
  await dialog.getByLabel('API Key', { exact: true }).fill('test-key');
  await dialog.getByLabel('Model', { exact: true }).fill('test-model');
}

test('模型、站点规则和域名表单不会被输入法 Enter 提交', async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page);
  const name = dialog.getByLabel('名称'); await name.fill('中文模型'); await fillModel(page);
  await expectImeProtected(name, async () => { await expect(name).toBeVisible(); await expect(dialog.getByRole('radiogroup')).toHaveCount(0); });
  await name.press('Enter'); await expect(dialog.getByRole('radio', { name: /中文模型/ })).toBeVisible();
  await category(page, '智能搜索'); await dialog.getByRole('tab', { name: '官方站点' }).click();
  await dialog.getByRole('button', { name: '添加站点', exact: true }).click();
  const entity = dialog.getByLabel('实体名称'); await entity.fill('中文站点'); await dialog.getByLabel('官方域名').fill('example.com');
  await expectImeProtected(entity, async () => { await expect(entity).toBeVisible(); await expect(dialog.locator('.as-rule-list .as-rule')).toHaveCount(0); });
  await entity.press('Enter'); await expect(entity).toHaveCount(0); await expect(dialog.locator('.as-rule-list')).toContainText('中文站点');
  await dialog.getByRole('tab', { name: '黑名单' }).click(); const domain = dialog.getByLabel('屏蔽域名'); await domain.fill('blocked.example');
  await expectImeProtected(domain, async () => { await expect(domain).toHaveValue('blocked.example'); await expect(dialog.locator('.as-rule')).toHaveCount(0); });
  await domain.press('Enter'); await expect(domain).toHaveValue(''); await expect(dialog.locator('.as-rule')).toContainText('blocked.example');
  expect(await writes(page)).toEqual([]);
});

test('单一左下图标入口、跨模块快捷键与未访问模块配置', async ({ page }, testInfo) => {
  const entry = page.getByRole('button', { name: '设置', exact: true });
  await expect(entry).toHaveCount(1); await expect(entry).toHaveText(''); await expect(entry).toHaveCSS('width', '32px');
  await expect(page.getByRole('group', { name: '全局工具' })).toHaveCSS('display', 'flex');
  await expect(entry.locator('path').first()).toHaveAttribute('d', iconPaths.settings[0]);
  await page.keyboard.press('ControlOrMeta+,');
  const dialog = dialogFor(page); const categories = dialog.getByRole('navigation', { name: '设置分类' });
  await expect(categories.getByRole('button')).toHaveText(['Prompt调试', '任务清单', '智能搜索']);
  await expect(page.locator('.prompt-debug')).toHaveCount(0); await expect(dialog.getByLabel('名称')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+,'); await expect(dialog).toHaveCount(1);
  await category(page, '任务清单'); await fillModel(page);
  await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog).not.toBeVisible();
  await entry.click(); await expect(categories.getByRole('button', { name: '任务清单' })).toHaveAttribute('aria-current', 'page');
  await expect(activePanel(page).getByLabel('Model', { exact: true })).toHaveValue('test-model');
  for (const width of [760, 1280]) {
    await page.setViewportSize({ width, height: 540 });
    await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeInViewport();
    await testInfo.attach(`settings-${width}`, { body: await page.screenshot(), contentType: 'image/png' });
  }
  await page.keyboard.press('Escape'); await expect(entry).toBeFocused();
  await page.getByRole('button', { name: '智能搜索', exact: true }).click(); await page.keyboard.press('ControlOrMeta+,');
  await expect(categories.getByRole('button', { name: '智能搜索' })).toHaveAttribute('aria-current', 'page');
});

test('滚动条仅在滚动时显示，保留右侧留白且不挤动内容', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 }); await page.getByRole('button', { name: '设置', exact: true }).click();
  const dialog = dialogFor(page); await category(page, '智能搜索');
  const layout = dialog.locator('.settings-layout'); const scroll = dialog.locator('.settings-panel:visible .settings-scroll');
  await expect(layout).not.toHaveClass(/is-scrolling/); await expect(scroll).toHaveCSS('padding-right', '12px');
  const width = await scroll.evaluate((element) => element.clientWidth);
  await scroll.hover(); await page.mouse.wheel(0, 150);
  await expect.poll(() => scroll.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(layout).toHaveClass(/is-scrolling/); await expect(layout).not.toHaveClass(/is-scrolling/);
  expect(await scroll.evaluate((element) => element.clientWidth)).toBe(width);
  await expect(dialog.getByRole('button', { name: '保存', exact: true })).toBeInViewport();
});

test('切换模块与页签保留全部草稿，保存一次写入全部模块并关闭', async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page);
  await dialog.getByLabel('名称').fill('新模型'); await fillModel(page);
  await category(page, '任务清单'); await fillModel(page);
  await category(page, '智能搜索'); await fillModel(page); await dialog.getByLabel('搜索 API Key').fill('搜索密钥');
  await dialog.getByRole('tab', { name: '官方站点' }).click(); await dialog.getByRole('button', { name: '添加站点' }).click();
  await dialog.getByLabel('实体名称').fill('示例'); await dialog.getByLabel('官方域名').fill('Example.com.');
  await dialog.getByRole('tab', { name: '黑名单' }).click(); await dialog.getByLabel('屏蔽域名').fill('Blocked.example');
  await category(page, 'Prompt调试'); await expect(dialog.getByLabel('名称')).toHaveValue('新模型');
  await category(page, '任务清单'); await expect(activePanel(page).getByLabel('Model', { exact: true })).toHaveValue('test-model');
  expect(await writes(page)).toEqual([]); await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog).not.toBeVisible();
  expect(await writes(page)).toEqual(['pd_save', 'tl_save_config', 'search_save_config', 'search_save_official', 'search_save_blacklist']);
  await page.getByRole('button', { name: '设置', exact: true }).click(); await category(page, '智能搜索');
  await expect(dialog.getByLabel('搜索 API Key')).toHaveValue('搜索密钥');
  await dialog.getByRole('tab', { name: '官方站点' }).click(); await expect(dialog.getByText('example.com', { exact: true })).toBeVisible();
  await dialog.getByRole('tab', { name: '黑名单' }).click(); await expect(dialog.getByText('blocked.example', { exact: true })).toBeVisible();
  await category(page, 'Prompt调试'); await expect(dialog.getByRole('radio', { name: /新模型/ })).toBeChecked();
});

for (const close of ['取消', '关闭设置', 'Escape']) test(`${close}直接关闭并丢弃全部草稿，不出现放弃提示`, async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page);
  await dialog.getByLabel('名称').fill('不会保存'); await fillModel(page);
  await dialog.getByRole('button', { name: '完成编辑' }).click();
  await category(page, '任务清单'); await fillModel(page);
  await category(page, '智能搜索'); await dialog.getByRole('tab', { name: '黑名单' }).click();
  await dialog.getByLabel('屏蔽域名').fill('blocked.example'); await dialog.getByRole('button', { name: '添加域名' }).click();
  if (close === 'Escape') await page.keyboard.press('Escape'); else await dialog.getByRole('button', { name: close, exact: true }).click();
  await expect(dialog).not.toBeVisible(); await expect(page.getByRole('alertdialog')).toHaveCount(0); expect(await writes(page)).toEqual([]);
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await dialog.getByRole('tab', { name: '黑名单' }).click(); await expect(dialog.getByText('blocked.example', { exact: true })).toHaveCount(0);
  await category(page, '任务清单'); await expect(activePanel(page).getByLabel('Model', { exact: true })).toHaveValue('');
  await category(page, 'Prompt调试'); await expect(dialog.getByLabel('名称')).toHaveValue('');
});

test('保存前校验所有模块，错误定位但不丢失其他草稿', async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page);
  await dialog.getByLabel('名称').fill('缺少参数'); await category(page, '任务清单'); await fillModel(page);
  await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('Prompt调试');
  await expect(dialog.getByLabel('名称')).toHaveValue('缺少参数'); expect(await writes(page)).toEqual([]);
  await fillModel(page); await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog).not.toBeVisible();
  expect(await writes(page)).toEqual(['pd_save', 'tl_save_config']);
});

test('删除和模型切换暂不写入，取消不改变原配置', async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page);
  for (const name of ['模型甲', '模型乙']) {
    if (name === '模型乙') await dialog.getByRole('button', { name: '添加模型' }).click();
    await dialog.getByLabel('名称').fill(name); await fillModel(page); await dialog.getByRole('button', { name: '完成编辑' }).click();
  }
  await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await dialog.getByRole('radio', { name: /模型乙/ }).check(); await dialog.getByRole('button', { name: '删除 模型甲' }).click();
  expect(await writes(page)).toEqual(['pd_save']); await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: /模型甲/ })).toBeChecked(); await expect(dialog.getByRole('radio', { name: /模型乙/ })).not.toBeChecked();
  await dialog.getByRole('button', { name: '删除 模型甲' }).click(); await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).not.toBeVisible(); await page.getByRole('button', { name: '设置', exact: true }).click();
  await expect(dialog.getByRole('radio', { name: /模型甲/ })).toHaveCount(0); await expect(dialog.getByRole('radio', { name: /模型乙/ })).toBeChecked();
});

test('保存失败保留草稿，请求中禁止离开，成功同步工作区并关闭', async ({ page }) => {
  await page.getByRole('button', { name: '智能搜索', exact: true }).click();
  const input = page.getByRole('textbox', { name: '输入问题' }); await input.fill('保留的问题');
  await expect(page.getByRole('button', { name: '发送', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '设置', exact: true }).click(); await fillModel(page); const dialog = dialogFor(page);
  await page.evaluate(() => { (window as unknown as { failSettingsSave: boolean }).failSettingsSave = true; });
  await dialog.getByRole('button', { name: '保存', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('模拟保存失败');
  await expect(dialog.getByLabel('Model', { exact: true })).toHaveValue('test-model');
  await page.evaluate(() => {
    const browser = window as unknown as { failSettingsSave: boolean; slowSettingsSave: boolean };
    browser.failSettingsSave = false; browser.slowSettingsSave = true;
  });
  await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog.getByRole('button', { name: '关闭设置' })).toBeDisabled(); await expect(dialog.getByRole('button', { name: '取消', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape'); await expect(dialog).toBeVisible(); await expect(dialog).not.toBeVisible();
  await expect(input).toHaveValue('保留的问题'); await expect(page.getByRole('button', { name: '发送', exact: true })).toBeEnabled();
});

test('站点与黑名单删除可以取消，仅全局保存时写入', async ({ page }) => {
  await page.getByRole('button', { name: '设置', exact: true }).click(); const dialog = dialogFor(page); await category(page, '智能搜索');
  await dialog.getByRole('tab', { name: '官方站点' }).click(); await dialog.getByRole('button', { name: '添加站点' }).click();
  await dialog.getByLabel('实体名称').fill('示例'); await dialog.getByLabel('官方域名').fill('example.com');
  await dialog.getByRole('button', { name: '完成编辑' }).click();
  await dialog.getByRole('tab', { name: '黑名单' }).click(); await dialog.getByLabel('屏蔽域名').fill('blocked.example');
  await dialog.getByRole('button', { name: '添加域名' }).click(); await dialog.getByRole('button', { name: '保存', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  for (const action of ['取消', '保存']) {
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await dialog.getByRole('tab', { name: '官方站点' }).click(); await dialog.getByRole('button', { name: '删除 示例' }).click();
    await dialog.getByRole('tab', { name: '黑名单' }).click(); await dialog.getByRole('button', { name: '删除 blocked.example' }).click();
    expect((await writes(page)).filter((name) => name.includes('delete'))).toEqual([]);
    await dialog.getByRole('button', { name: action, exact: true }).click(); await expect(dialog).not.toBeVisible();
  }
  expect(await writes(page)).toEqual(['search_save_official', 'search_save_blacklist', 'search_delete_official', 'search_delete_blacklist']);
});
