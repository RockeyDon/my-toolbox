import { expect, test, type Page } from '@playwright/test';
import { iconPaths } from '../../frontend/src/components/icon-paths';

function installThemeMock() {
  const browser = window as unknown as { isTauri: boolean; __TAURI_INTERNALS__: Record<string, unknown>; failThemeSave: boolean; themeWrites: number; failThemeLoad: boolean };
  browser.isTauri = true; browser.themeWrites = 0; browser.failThemeSave = false; browser.failThemeLoad = false;
  const model = { baseUrl: 'https://model.test/v1', apiKey: 'test', model: 'test-model', mode: 'chatCompletions' };
  browser.__TAURI_INTERNALS__ = {
    invoke: async (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'theme_load') {
        if (browser.failThemeLoad || sessionStorage.getItem('theme-load-error')) throw new Error('配置读取失败');
        return JSON.parse(localStorage.getItem('theme-test-config') ?? '{"version":1,"mode":"light"}');
      }
      if (name === 'theme_save') {
        browser.themeWrites++;
        await new Promise((resolve) => setTimeout(resolve, 80));
        if (browser.failThemeSave) throw new Error('保存失败');
        localStorage.setItem('theme-test-config', JSON.stringify(args.config)); return args.config;
      }
      if (name === 'pd_load') return { version: 1, models: [{ ...model, id: 'test', name: '测试模型', selected: true }] };
      if (name === 'tl_load') {
        const now = new Date().toISOString();
        return [{ id: 'visual-task', title: '发布工具箱', status: 'active', position: 0, createdAt: now, touchedAt: now, stopLineId: null,
          doneAt: null, deletedAt: null, waiting: [{ name: '设计确认', since: now, until: null, heardLineId: null }],
          lines: [{ id: 'line', taskId: 'visual-task', kind: 'todo', text: '检查主题与可读性', createdAt: now, editedAt: null,
            checkedAt: null, answer: null, answeredAt: null }] }];
      }
      if (name === 'tl_load_config') return { version: 1, modelProfile: model };
      if (name === 'search_load_config') return { version: 1, modelProfile: model, searchApiKey: 'test' };
      if (name === 'search_list_official' || name === 'search_list_blacklist') return [];
      if (name === 'qc_load') return { config: { version: 1, commands: [{ id: 'test', name: '检查环境', command: 'pwd' }],
        shells: { selectedId: 'system-default', discovered: [], manual: [], lastScannedAt: null } },
        defaultShell: { id: 'system-default', name: 'zsh', path: '/bin/zsh', kind: 'posix' }, defaultError: null, unavailableIds: [] };
      if (name === 'qc_create_tab') return 'tab-1';
      throw new Error(`Unimplemented mock Tauri command: ${name}`);
    },
    transformCallback: () => 1, unregisterCallback: () => undefined,
  };
}
const control = (page: Page) => page.getByRole('button', { name: /切换到.*主题/ });
async function longPress(page: Page) {
  await control(page).hover(); await page.mouse.down();
  await expect(page.getByRole('menu', { name: '主题模式' })).toBeVisible(); await page.mouse.up();
}
async function choose(page: Page, name: string) {
  await longPress(page); await page.getByRole('menuitemradio', { name, exact: true }).click(); await expect(control(page)).toBeEnabled();
}
async function theme(page: Page, value: string) { await expect(page.locator('html')).toHaveAttribute('data-theme', value); }

test.beforeEach(async ({ page }) => { await page.addInitScript(installThemeMock); await page.emulateMedia({ colorScheme: 'light' }); });

test('短按、长按与持久化，并保留编辑器实例和内容', async ({ page }) => {
  await page.goto('/'); await theme(page, 'light');
  const editor = page.getByRole('textbox', { name: 'JSON 编辑器' }); await editor.fill('{"主题":"草稿"}');
  await editor.evaluate((element) => { element.setAttribute('data-retained', 'true'); });
  await expect(control(page).locator('path').first()).toHaveAttribute('d', iconPaths.moon[0]);
  await control(page).click(); await theme(page, 'dark');
  await expect(control(page).locator('path').first()).toHaveAttribute('d', iconPaths.sun[0]);
  await expect(editor).toHaveText('{"主题":"草稿"}'); await expect(editor).toHaveAttribute('data-retained', 'true');
  await longPress(page); await theme(page, 'dark');
  await expect(page.getByRole('menuitemradio', { name: '暗色', exact: true })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('menuitemradio')).toHaveCount(3);
  await page.keyboard.press('Escape'); await expect(control(page)).toBeFocused();
  await page.reload(); await theme(page, 'dark');
});

test('跟随系统响应变化，短按保存为相反固定模式', async ({ page }) => {
  await page.goto('/'); await choose(page, '跟随系统');
  expect(await page.evaluate(() => localStorage.getItem('theme-test-config'))).toContain('system');
  await page.emulateMedia({ colorScheme: 'dark' }); await theme(page, 'dark');
  await longPress(page); await expect(page.getByRole('menuitemradio', { name: '跟随系统' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape'); await control(page).click(); await theme(page, 'light');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('theme-test-config')!).mode)).toBe('light');
  await page.emulateMedia({ colorScheme: 'light' }); await page.emulateMedia({ colorScheme: 'dark' }); await theme(page, 'light');
});

test('移出取消长按，外部关闭和键盘长按选择', async ({ page }) => {
  await page.goto('/'); await theme(page, 'light');
  await control(page).hover(); await page.mouse.down(); await page.mouse.move(400, 200); await page.mouse.up();
  await expect(page.getByRole('menu')).toHaveCount(0); await theme(page, 'light');
  await control(page).focus(); await page.keyboard.down('Space');
  await expect(page.getByRole('menu')).toBeVisible(); await page.keyboard.up('Space');
  await expect(page.getByRole('menu')).toBeVisible(); await theme(page, 'light');
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space'); await theme(page, 'dark');
  await longPress(page); await page.getByRole('tab', { name: /JSON格式化/ }).click(); await expect(page.getByRole('menu')).toHaveCount(0);
  await control(page).focus(); await page.keyboard.press('Enter'); await theme(page, 'light');
});

test('读写失败明确报错并能重试', async ({ page }) => {
  await page.goto('/'); await theme(page, 'light');
  await page.evaluate(() => { (window as unknown as { failThemeSave: boolean }).failThemeSave = true; });
  await control(page).click(); await expect(page.getByRole('alert')).toContainText('保存失败'); await theme(page, 'light');
  await page.evaluate(() => { sessionStorage.setItem('theme-load-error', '1'); }); await page.reload();
  await expect(page.getByRole('alert')).toContainText('读取主题配置失败'); await expect(page.getByRole('navigation', { name: '工具菜单' })).toHaveCount(0);
  await page.evaluate(() => sessionStorage.removeItem('theme-load-error'));
  await page.getByRole('button', { name: '重试' }).click(); await expect(control(page)).toBeVisible();
});

test('两套主题覆盖全部模块、设置和最小窗口', async ({ page }, testInfo) => {
  await page.goto('/');
  for (const mode of ['light', 'dark']) {
    if (mode === 'dark') { await control(page).click(); await theme(page, 'dark'); }
    for (const name of ['字符工具', '快捷命令', 'Prompt调试', '任务清单', '智能搜索']) {
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('.module-view:not([hidden])')).toBeVisible();
      if (name === '字符工具') {
        await page.getByRole('textbox', { name: 'JSON 编辑器' }).fill('{"主题":"柔和蓝灰","数量":3,"启用":true,"空值":null}');
        await page.getByRole('button', { name: '格式化', exact: true }).click();
      }
      if (name === '任务清单') await expect(page.locator('.tl-task-title').filter({ hasText: '发布工具箱' })).toBeVisible();
      await testInfo.attach(`${mode}-${name}`, { body: await page.screenshot({ path: testInfo.outputPath(`${mode}-${name}.png`) }), contentType: 'image/png' });
    }
    await page.getByRole('button', { name: '设置', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await testInfo.attach(`${mode}-settings`, { body: await page.screenshot({ path: testInfo.outputPath(`${mode}-settings.png`) }), contentType: 'image/png' });
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 760, height: 540 });
  await longPress(page); await expect(page.getByRole('menu')).toBeInViewport();
  await testInfo.attach('dark-small-menu', { body: await page.screenshot({ path: testInfo.outputPath('dark-small-menu.png') }), contentType: 'image/png' });
});


test('暗色实际交互截图：折叠、搜索、诊断和设置', async ({ page }, testInfo) => {
  await page.goto('/'); await control(page).click(); await theme(page, 'dark');
  const shot = async (name: string) => { await page.screenshot({ path: testInfo.outputPath(`${name}.png`) }); };
  const editor = page.getByRole('textbox', { name: 'JSON 编辑器' });
  await editor.fill('{"主题":"柔和蓝灰","配置":{"跟随系统":true,"数量":3},"列表":[1,2,3]}');
  await page.getByRole('button', { name: '格式化', exact: true }).click();
  await page.getByRole('button', { name: '全部收起', exact: true }).click();
  await expect(page.locator('.cm-foldPlaceholder').first()).toBeVisible();
  await expect(page.locator('.cm-foldPlaceholder').first()).toHaveCSS('background-color', 'rgb(44, 57, 77)');
  await shot('editor-fold');
  await page.locator('.cm-foldPlaceholder').first().click();
  await editor.press(process.platform === 'darwin' ? 'Meta+f' : 'Control+f');
  await page.locator('input[name=search]').fill('主题');
  await page.locator('input[name=search]').press('Enter'); await shot('editor-search');
  await page.locator('input[name=search]').press('Escape');
  await editor.fill('{"主题": invalid}'); await page.getByRole('button', { name: '格式化', exact: true }).click();
  await expect(page.locator('.cm-lintRange-error')).toBeVisible();
  await page.locator('.cm-lintRange-error').hover();
  await expect(page.locator('.cm-tooltip-lint')).toBeVisible();
  await expect(page.locator('.cm-tooltip').filter({ has: page.locator('.cm-tooltip-lint') })).toHaveCSS('background-color', 'rgb(34, 44, 59)');
  await expect(page.locator('.cm-lint-marker-error')).toHaveCSS('content', 'normal');
  await expect(page.locator('.cm-lintRange-error')).toHaveCSS('background-image', 'none'); await shot('editor-error');
  await page.getByRole('button', { name: '任务清单', exact: true }).click();
  await expect(page.locator('.tl-task-title').filter({ hasText: '发布工具箱' })).toBeVisible(); await shot('tasks');
  await page.getByRole('button', { name: '设置', exact: true }).click();
  await page.getByRole('button', { name: 'Prompt调试', exact: true }).last().click();
  await shot('settings'); await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '快捷命令', exact: true }).click();
  await page.getByRole('button', { name: '添加命令', exact: true }).click(); await shot('command-dialog');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '字符工具', exact: true }).click();
  await page.getByRole('tab', { name: '长文本转换' }).click();
  const text = page.getByRole('textbox', { name: '文本编辑器' }); await text.fill('theme theme theme'); await text.press('Home');
  for (let index = 0; index < 5; index++) await text.press('Shift+ArrowRight');
  await expect(page.locator('.cm-selectionMatch')).toHaveCount(2);
  await expect(page.locator('.cm-selectionMatch').first()).toHaveCSS('background-color', 'rgb(49, 77, 70)');
  await expect(page.locator('.cm-selectionBackground').first()).toHaveCSS('background-color', 'rgb(59, 82, 117)');
  await expect(page.locator('.cm-cursor').first()).toHaveCSS('border-left-color', 'rgb(164, 196, 240)'); await shot('editor-selection');
  await longPress(page); await shot('theme-menu');
});
