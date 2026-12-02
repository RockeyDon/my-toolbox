import { expect, type Locator } from '@playwright/test';

export async function expectImeProtected(input: Locator, unchanged: () => Promise<void>, form = true) {
  for (const native of [{ isComposing: true }, { keyCode: 229 }]) {
    expect(await input.evaluate((element, native) => !element.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', bubbles: true, cancelable: true, ...native,
    })), native)).toBe(true);
    await unchanged();
  }
  await input.dispatchEvent('compositionstart');
  await input.press('Enter');
  await unchanged();
  if (form) {
    await input.evaluate((element) => (element as HTMLInputElement | HTMLTextAreaElement).form!.requestSubmit());
    await unchanged();
  }
  expect(await input.evaluate((element, form) => {
    element.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    const cancelled = !element.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    if (form) (element as HTMLInputElement | HTMLTextAreaElement).form!.requestSubmit();
    return cancelled;
  }, form)).toBe(true);
  await unchanged();
  await input.page().waitForTimeout(60);
}
