import { catalogs } from '@study/localization';

import { test } from './harness/index.ts';

const copy = catalogs.english;

test('Keyboard search expands the sidebar and recovers from no matches', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  expectAccessibility
}) => {
  const original = 'Willowbank survey\n\nMeasure the river beside the footbridge.';
  const note = await rpc.client.notes.createUntitledNote({
    initialMessage: { text: original, sourceIds: [] }
  });

  await page.goto('/notes');
  const search = page.getByRole('searchbox', { name: copy.FilterListedNotes, exact: true });
  const result = page.locator(`a[href="/notes/${String(note.id)}"]`);

  await expect(search).toBeVisible();
  await page.getByRole('button', { name: copy.ToggleSidebar }).click();
  await expect(search).toBeHidden();
  await page.keyboard.press('ControlOrMeta+k');
  await expect(search).toBeVisible();
  await expect(search).toBeFocused();
  await expectScreenshot('shortcut-expanded-sidebar', {
    focus: 'preserve',
    ready: () => expect(search).toBeFocused()
  });
  await search.fill('footbridge');
  await expect(page.getByText(copy.SearchNoResults, { exact: true })).toBeVisible();
  await expect(result).toHaveCount(0);
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(result).toBeVisible();
  await expectScreenshot('escape-restored-notes', {
    ready: () => expect(result).toBeVisible()
  });
  await search.fill(note.title.toUpperCase());
  await expect(result).toBeVisible();
  await expectAccessibility('filtered-notes');
  await search.press('Escape');
  await result.press('Enter');
  await expect(page).toHaveURL('/notes/' + String(note.id));
  await expect(search).toHaveValue('');
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
  const paragraphs = editor.locator('p');
  const expected = original.split('\n\n');

  await expect(paragraphs).toHaveText(expected);
  await expectScreenshot('result-opened', {
    ready: () => expect(paragraphs).toHaveText(expected)
  });
  await page.reload();
  await expect(paragraphs).toHaveText(expected);
  await expect(search).toHaveValue('');
  await expect(result).toHaveCount(1);
});
