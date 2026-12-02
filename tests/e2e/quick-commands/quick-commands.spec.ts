import { expect, test } from '@playwright/test';
import { expectImeProtected } from '../ime-helpers';

function installMock() {
  const browser = window as unknown as {
    isTauri: boolean;
    __TAURI_INTERNALS__: {
      invoke: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
      transformCallback: (callback: (event: { index: number; message?: unknown }) => void) => number;
      unregisterCallback: (id: number) => boolean;
      runCallback: (id: number, event: { index: number; message?: unknown }) => void;
      convertFileSrc: (path: string) => string;
      metadata: () => { currentWindow: { label: string }; currentWebview: { label: string } };
    };
    mockConfig: { version: number; commands: { id: string; name: string; command: string }[]; shells: Record<string, unknown> };
    mockTabs: Map<string, { onmessage: (event: unknown) => void }>;
    mockSerial: number;
  };
  const callbacks = new Map<number, (event: { index: number; message?: unknown }) => void>();
  let callbackId = 0;
  browser.mockConfig = { version: 1, commands: [], shells: {
    selectedId: 'system-default', discovered: [], manual: [], lastScannedAt: null,
  } };
  browser.mockTabs = new Map();
  browser.mockSerial = 0;
  browser.isTauri = true;
  const configuration = () => ({
    config: structuredClone(browser.mockConfig),
    defaultShell: { id: 'system-default', name: 'zsh', path: '/bin/zsh', kind: 'posix' },
    defaultError: null, unavailableIds: [],
  });
  browser.__TAURI_INTERNALS__ = {
    invoke: async (name: string, args: Record<string, unknown> = {}) => {
      if (name === 'theme_load') return { version: 1, mode: 'light' };
      if (name === 'theme_save') return args.config;
      if (name === 'qc_load' || name === 'qc_scan') return configuration();
      if (name === 'qc_create_tab') {
        const id = `tab-${++browser.mockSerial}`;
        const channelId = (args.channel as { id: number }).id;
        let messageIndex = 0;
        const tab = { onmessage: (event: unknown) => browser.__TAURI_INTERNALS__.runCallback(channelId, {
          index: messageIndex++, message: event,
        }) };
        browser.mockTabs.set(id, tab);
        setTimeout(() => tab.onmessage({ type: 'state', tabId: id, state: {
          queue: [], current: null, runId: null, interruptSent: false, closing: false, lastResult: null,
        } }), 0);
        return id;
      }
      if (name === 'qc_close_tab') { browser.mockTabs.delete(String(args.tabId)); return null; }
      if (name === 'qc_update') {
        const change = args.change as { type: string; command?: { id: string; name: string; command: string }; ids?: string[] };
        if (change.type === 'saveCommand' && change.command) {
          const index = browser.mockConfig.commands.findIndex((item) => item.id === change.command?.id);
          if (index < 0) browser.mockConfig.commands.push(change.command);
          else browser.mockConfig.commands[index] = change.command;
        }
        if (change.type === 'reorder' && change.ids) {
          browser.mockConfig.commands.sort((a, b) => change.ids!.indexOf(a.id) - change.ids!.indexOf(b.id));
        }
        return configuration();
      }
      if (name === 'qc_submit') {
        const item = browser.mockConfig.commands.find((value) => value.id === args.commandId);
        const tabId = String(args.tabId);
        const runId = `run-${browser.mockSerial}`;
        const channel = browser.mockTabs.get(tabId);
        channel?.onmessage({ type: 'started', tabId, runId,
          item: { ...item!, shell: { id: 'system-default', name: 'zsh', path: '/bin/zsh', kind: 'posix' } },
          startedAt: Date.now(),
        });
        channel?.onmessage({ type: 'output', tabId, runId, text: `模拟输出：${item?.name ?? ''}`, stream: 'stdout' });
        channel?.onmessage({ type: 'finished', tabId, runId, result: '退出码 0 · 0.1 秒' });
        return null;
      }
      if (name === 'qc_delete_queue' || name === 'qc_interrupt') return null;
      throw new Error(`Unimplemented mock Tauri command: ${name}`);
    },
    transformCallback: (callback: (event: { index: number; message?: unknown }) => void) => {
      callbacks.set(++callbackId, callback); return callbackId;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    runCallback: (id: number, event: { index: number; message?: unknown }) => callbacks.get(id)?.(event),
    convertFileSrc: (path: string) => path,
    metadata: () => ({ currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }),
  };
}

test.beforeEach(async ({ page }) => { await page.addInitScript(installMock); });

test('命令和 Shell 表单的输入法 Enter 不保存，普通 Enter 仍保存', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: '快捷命令', exact: true }).click();
  await page.getByRole('button', { name: '添加命令', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '添加命令' }); const name = dialog.getByLabel('名称');
  await name.fill('中文命令'); const command = dialog.getByRole('textbox', { name: '命令' }); await command.fill('echo hello');
  const unchanged = async () => {
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { mockConfig: { commands: unknown[] } }).mockConfig.commands)).toHaveLength(0);
  };
  await expectImeProtected(name, unchanged); await expectImeProtected(command, unchanged);
  await command.press('Shift+Enter'); await expect(command).toHaveValue('echo hello\n');
  await name.press('Enter'); await expect(dialog).toHaveCount(0); await expect(page.getByRole('button', { name: '中文命令', exact: true })).toBeVisible();
  await page.getByRole('group', { name: '选择执行 Shell' }).locator('summary').click();
  await page.getByRole('button', { name: '手动添加…' }).click();
  const shell = page.getByRole('dialog', { name: '手动添加 Shell' }); const shellName = shell.getByLabel('显示名称（可选）');
  await shellName.fill('中文终端'); await shell.getByRole('textbox', { name: '可执行文件' }).fill('/bin/zsh');
  await expectImeProtected(shellName, async () => { await expect(shell).toBeVisible(); });
  await shellName.press('Enter'); await expect(shell).toHaveCount(0);
});

test('toolbar follows the light workspace and starts with empty configuration', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '快捷命令' }).click();
  await expect(page.getByRole('button', { name: '添加命令' })).toBeVisible();
  await expect(page.getByRole('group', { name: '选择执行 Shell' })).toBeVisible();
  await expect(page.locator('.qc-output-panel')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
});

test('Shell 选择浮层展开不改变命令区和输出区布局', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 });
  await page.goto('/');
  await page.getByRole('button', { name: '快捷命令', exact: true }).click();
  const selector = page.getByRole('group', { name: '选择执行 Shell' });
  await expect(selector).toBeVisible();
  const grid = page.locator('.command-grid');
  const output = page.locator('.qc-output-panel');
  const gridBounds = await grid.boundingBox();
  const outputBounds = await output.boundingBox();
  await selector.locator('summary').click();
  const options = selector.locator('.shell-options');
  await expect(options).toBeVisible();
  await expect(options).toHaveCSS('position', 'absolute');
  expect(await grid.boundingBox()).toEqual(gridBounds);
  expect(await output.boundingBox()).toEqual(outputBounds);
  const optionsBounds = await options.boundingBox();
  const selectorBounds = await selector.boundingBox();
  expect(optionsBounds!.y).toBeGreaterThanOrEqual(selectorBounds!.y + selectorBounds!.height);
  expect(optionsBounds!.x + optionsBounds!.width).toBeLessThanOrEqual(760);
  expect(optionsBounds!.y + optionsBounds!.height).toBeLessThanOrEqual(540);
  await page.getByRole('button', { name: '手动添加…' }).click();
  await expect(page.getByRole('dialog', { name: '手动添加 Shell' })).toBeVisible();
});

for (const theme of ['light', 'dark']) {
  test(`Shell 选择器在 ${theme} 主题下保持长名称和路径紧凑`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 760, height: 540 });
    await page.goto('/');
    await page.evaluate(() => {
      const browser = window as unknown as { mockConfig: { shells: Record<string, unknown> } };
      browser.mockConfig.shells.selectedId = 'custom';
      browser.mockConfig.shells.discovered = [{ id: 'bash', name: 'bash', path: '/bin/bash', kind: 'posix' }];
      browser.mockConfig.shells.manual = [{ id: 'custom', name: '用于项目开发的自定义命令行环境名称很长',
        path: '/Users/developer/projects/custom-shell-environments/very-long-directory/bin/zsh', kind: 'posix' }];
    });
    await page.getByRole('button', { name: '快捷命令', exact: true }).click();
    const selector = page.getByRole('group', { name: '选择执行 Shell' });
    await expect(selector).toBeVisible();
    await page.evaluate((value) => { document.documentElement.dataset.theme = value; }, theme);
    const trigger = selector.locator('summary');
    expect((await trigger.boundingBox())!.width).toBeLessThanOrEqual(280);
    await expect(trigger).toHaveAttribute('title', /用于项目开发.*\n\/Users\/developer/);
    await trigger.click();
    const options = selector.locator('.shell-options');
    await expect(options).toHaveCSS('width', '320px');
    const selected = options.locator('.shell-choice[aria-pressed="true"]');
    await expect(selected).toHaveCSS('border-top-width', '0px');
    await expect(selected.locator('small')).toHaveCSS('white-space', 'nowrap');
    expect(await selected.locator('small').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
    expect(await options.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`shell-selector-${theme}.png`) });
  });
}

test('command editing, keyboard sorting and output tabs fit the minimum window', async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 540 });
  await page.goto('/');
  await page.getByRole('button', { name: '快捷命令' }).click();
  await page.getByRole('button', { name: '添加命令' }).click();
  await expect(page.getByRole('dialog', { name: '添加命令' })).toBeVisible();
  await page.getByLabel('名称').fill('检查仓库');
  await page.getByRole('textbox', { name: '命令' }).fill('git status --short');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  const command = page.getByRole('button', { name: '检查仓库', exact: true });
  await expect(command).toBeVisible();
  await command.click();
  await expect(page.getByRole('tab', { name: /终端 1/ })).toBeVisible();
  await expect(page.getByLabel('命令输出', { exact: true })).toContainText('模拟输出：检查仓库');
  for (const name of ['编辑命令 检查仓库', '删除命令 检查仓库', '复制输出', '清空输出']) {
    const action = page.getByRole('button', { name, exact: true });
    await expect(action).toHaveText('');
    await expect(action).toHaveCSS('width', '28px');
    await expect(action).toHaveCSS('height', '28px');
    await expect(action).toHaveCSS('border-top-width', '0px');
  }
  for (const name of ['编辑命令 检查仓库', '删除命令 检查仓库']) {
    const action = page.getByRole('button', { name, exact: true });
    const idleColor = await action.evaluate((element) => getComputedStyle(element).color);
    await action.hover();
    await expect(action).not.toHaveCSS('color', idleColor);
    await page.mouse.move(0, 0);
    await expect(action).toHaveCSS('color', idleColor);
  }
  await page.getByRole('button', { name: '清空输出' }).click();
  await expect(page.getByLabel('命令输出', { exact: true })).toBeEmpty();
  await page.getByRole('button', { name: '新建输出标签' }).click();
  await expect(page.getByRole('tab', { name: /终端 2/ })).toBeVisible();
  await expect(page.evaluate(() => [document.documentElement.scrollWidth <= innerWidth, document.documentElement.scrollHeight <= innerHeight])).resolves.toEqual([true, true]);
});
