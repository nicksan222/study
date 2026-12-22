import { catalogs } from '@study/localization';

import { test } from './harness/index.ts';

const copy = catalogs.english;

// A new page becomes a saved note while the person is still writing in it.
test.describe('a draft that becomes a note mid-sentence', () => {
  test.beforeEach(async ({ page, expect }) => {
    await page.goto('/notes');
    await page.getByRole('textbox', { name: copy.NoteCompose }).click();
    await expect(page.getByRole('textbox', { name: copy.NoteCompose })).toBeFocused();
  });

  test('keeps the slash menu open until a choice is made', async ({
    page,
    expectScreenshot,
    expect
  }) => {
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor });
    const menu = page.getByRole('listbox');

    await page.keyboard.type('Hi there');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('/');
    await expect(menu).toBeVisible();
    await page.clock.fastForward(1000);
    await expect(menu).toBeVisible();
    await page.keyboard.type('quo');
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await page.clock.fastForward(1000);
    await expect(page).toHaveURL(/\/notes\/\d+$/);
    await expect(editor).toBeFocused();
    await page.keyboard.type('done');
    await expect(editor.locator('blockquote')).toHaveText(/done$/);
    await expectScreenshot('quote-from-menu', {
      ready: () => expect(editor.locator('blockquote')).toHaveText(/done$/)
    });
  });

  test('saves the draft while the slash menu is open', async ({
    page,
    expectScreenshot,
    expect
  }) => {
    await page.keyboard.type('Hi there');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/');
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.clock.fastForward(1000);
    await expect(page.locator('aside, nav').getByText('Hi there').first()).toBeVisible();
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.reload();
    await expect(page.locator('aside, nav').getByText('Hi there').first()).toBeVisible();
    await expectScreenshot('saved-draft', {
      ready: () => expect(page.locator('aside, nav').getByText('Hi there').first()).toBeVisible()
    });
  });

  test('keeps the placeholder away from text', async ({ page, expectScreenshot, expect }) => {
    const starter = page.getByRole('textbox', { name: copy.NoteCompose });
    const placeholder = { pseudo: 'before' } as const;

    await expect(starter).toHaveCSS('content', `"${copy.NoteWritingPlaceholder}"`, placeholder);
    await page.keyboard.type('Hi there');
    await page.keyboard.press('Shift+Enter');
    await expect(starter).toHaveCSS('content', 'none', placeholder);
    await page.keyboard.type('more');
    await expect(starter).toHaveText('Hi there\nmore', { useInnerText: true });
    await expect(starter).toHaveCSS('content', 'none', placeholder);
    await expectScreenshot('text-without-placeholder', {
      ready: () => expect(starter).toHaveText('Hi there\nmore', { useInnerText: true })
    });
  });

  test('keeps the caret and an empty last line', async ({ page, expectScreenshot, expect }) => {
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor });

    // ProseMirror undoes a caret move to the start of the text within 200 ms of focus, and the
    // harness holds the date still at 11:00:00.
    await page.clock.setFixedTime('2026-11-13T11:00:01.000Z');
    await page.keyboard.type('one three');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Home');

    for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowRight');

    await page.clock.fastForward(1000);
    await expect(page).toHaveURL(/\/notes\/\d+$/);
    await expect(editor).toBeFocused();
    await page.keyboard.type('two ');
    await expect(editor.locator('p')).toHaveText(['one two three', '']);
    await expectScreenshot('caret-kept', {
      ready: () => expect(editor.locator('p')).toHaveText(['one two three', ''])
    });
  });

  test('keeps every key typed while the note opens', async ({ page, expectScreenshot, expect }) => {
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor });
    const text = Array.from({ length: 60 }, (_, index) => `word${index}`).join(' ');

    await page.keyboard.type('start ');
    await page.clock.fastForward(1000);
    await page.keyboard.type(text);
    await expect(page).toHaveURL(/\/notes\/\d+$/);
    await expect(editor).toHaveText(`start ${text}`);
    await expectScreenshot('every-key-kept', {
      ready: () => expect(editor).toHaveText(`start ${text}`)
    });
  });

  test('waits for an open formula dialog', async ({ page, expectScreenshot, expect }) => {
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor });
    const dialog = page.getByRole('dialog');

    await page.keyboard.type('Area ');
    await page.getByRole('button', { name: copy.NoteFormula, exact: true }).click();
    await expect(dialog).toBeVisible();
    await page.clock.fastForward(1000);
    await expect(page).toHaveURL(/\/notes$/);
    await dialog.getByRole('textbox').fill('a^2');
    await dialog.getByRole('textbox').press('Enter');
    await expect(dialog).toBeHidden();
    await page.clock.fastForward(1000);
    await expect(page).toHaveURL(/\/notes\/\d+$/);
    await expect(editor.locator('.katex')).toHaveCount(1);
    await page.keyboard.type(' of a square');
    await expect(editor).toContainText('of a square');
    await expectScreenshot('formula-inserted', {
      ready: () => expect(editor.locator('.katex')).toHaveCount(1)
    });
  });
});
