import { catalogs } from '@study/localization';
import { maxAgentRuleLength } from '@study/server/api';
import type { Locator, Page } from 'playwright';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';
import type { ExpectScreenshot } from './harness/screenshots.ts';

const copy = catalogs.english;

/**
 * Success notices close on a live timer, so captures taken after one would otherwise show however
 * many earlier notices are still open. Confirm the notice, then dismiss it before the next capture.
 */
async function dismissNotice(
  { expect }: Pick<BrowserFixtures, 'expect'>,
  page: Page,
  title: string
) {
  const notice = page.locator('.ui-toast').filter({ has: page.getByText(title, { exact: true }) });

  await expect(notice).toHaveCount(1);
  // Hovering pauses the close timer, so the notice stays put until it is dismissed.
  await notice.hover();
  await notice.getByRole('button', { name: copy.Close, exact: true }).click();
  await expect(notice).toHaveCount(0);
}

test('Closing Settings preserves the underlying route', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await expect(dialog).toBeVisible();
  await expect(dialog).toBeFocused();
  await expectScreenshot('settings', {
    ready: () => expect(dialog).toBeVisible()
  });
  await expectAccessibility('settings');
  await dialog.getByRole('button', { name: copy.Close }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole('textbox', { name: copy.NoteCompose })).toBeVisible();
  await expectScreenshot('closed', {
    ready: () => expect(page.getByRole('textbox', { name: copy.NoteCompose })).toBeVisible()
  });
  await expectAccessibility('composer');
});

test('Settings search recovers from no matches and follows the persisted language', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  const italian = catalogs.italian;

  await page.goto('/notes');
  const opener = page.getByRole('button', { name: copy.Settings, exact: true });

  await opener.click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const search = dialog.getByRole('searchbox', { name: copy.SearchSettings });
  const results = dialog.getByRole('region', { name: copy.SettingsSearchMatches });

  await search.fill('no-such-setting-928');
  await expect(results.getByRole('status')).toHaveText(copy.SearchNoResults);
  await expect(results.getByRole('button')).toHaveCount(0);
  await search.press('Home');
  await expect(search).toHaveJSProperty('selectionStart', 0);
  await expect(search).toHaveJSProperty('scrollLeft', 0);
  await expectScreenshot('no-matches', {
    ready: () => expect(results.getByRole('status')).toHaveText(copy.SearchNoResults)
  });
  await search.fill(`  ${copy.WorkspaceAutosave.toLocaleUpperCase()}  `);
  const writing = results.getByRole('button', { name: copy.WorkspaceWritingTitle, exact: true });

  await expect(writing).toBeVisible();
  await expectScreenshot('keyword-result', {
    ready: () => expect(writing).toBeVisible()
  });
  await writing.press('Enter');
  await expect(search).toHaveValue('');
  await expect(
    dialog.getByRole('spinbutton', { name: copy.WorkspaceAutosave, exact: true })
  ).toBeVisible();
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.GeneralSettingsTitle, exact: true })
    .click();
  await dialog.getByRole('combobox', { name: copy.GeneralSettingsLanguage }).click();
  await page.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  const localized = page.getByRole('dialog', { name: italian.Settings });
  const language = localized.getByRole('combobox', { name: italian.GeneralSettingsLanguage });

  await expect(language).toHaveText(italian.ItalianOwnName);
  await expect(language).toBeEnabled();
  await localized.getByRole('button', { name: italian.Close }).click();
  await page.reload();
  await page.getByRole('button', { name: italian.Settings, exact: true }).click();
  const localizedSearch = localized.getByRole('searchbox', { name: italian.SearchSettings });

  await localizedSearch.fill(italian.WorkspaceReaderFont);
  await localized
    .getByRole('region', { name: italian.SettingsSearchMatches })
    .getByRole('button', { name: italian.WorkspaceReadingTitle, exact: true })
    .click();
  await expect(localizedSearch).toHaveValue('');
  const font = localized.getByRole('spinbutton', {
    name: italian.WorkspaceReaderFont,
    exact: true
  });

  await expect(font).toBeVisible();
  const bounds = await localized.boundingBox();

  expect(bounds).not.toBeNull();
  expect(bounds!.y).toBeGreaterThanOrEqual(0);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(900);
  await expectScreenshot('reading', {
    ready: () => expect(font).toBeVisible()
  });
  await expectAccessibility('italian-reading');
  await localizedSearch.press('Escape');
  await expect(localized).toBeHidden();
  await expect(page).toHaveURL(/\/notes$/);
  await expect(page.getByRole('button', { name: italian.Settings, exact: true })).toBeFocused();
});

test(
  'Writing settings validate numbers and apply editor and page preferences',
  { tag: '@long' },
  async ({ page, rpc, expectScreenshot, expectAccessibility, expect }) => {
    const draft = 'A field observation is saved directly in the notebook editor.';
    const { id } = await rpc.client.notes.createUntitledNote({
      initialMessage: { notebookBody: true, text: draft }
    });

    await page.goto('/notes/' + id);
    const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
    const saved = page
      .getByRole('status')
      .filter({ hasText: new RegExp('^' + copy.NoteAutosaved + '$') });

    await expect(editor).toHaveText(draft);
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.Settings });
    const navigation = dialog.getByRole('navigation', { name: copy.Settings });
    const writing = navigation.getByRole('button', {
      name: copy.WorkspaceWritingTitle,
      exact: true
    });

    await writing.click();
    const autosave = dialog.getByRole('spinbutton', { name: copy.WorkspaceAutosave, exact: true });
    const writingSection = autosave.locator('xpath=ancestor::section[1]');
    const font = dialog.getByRole('spinbutton', { name: copy.WorkspaceEditorFont, exact: true });
    const fontSection = font.locator('xpath=ancestor::section[1]');
    const spellcheck = dialog.getByRole('switch', { name: copy.WorkspaceSpellcheck, exact: true });
    const expand = dialog.getByRole('switch', { name: copy.WorkspaceExpandPages, exact: true });

    await expect(autosave).toHaveValue('3');
    await expect(font).toHaveValue('16');
    await expect(writingSection).toHaveAttribute('aria-busy', 'false');
    await expect(fontSection).toHaveAttribute('aria-busy', 'false');
    await expect(spellcheck).toBeChecked();
    await expect(expand).not.toBeChecked();
    await expectScreenshot('writing-defaults', {
      ready: () => expect(font).toHaveValue('16')
    });

    for (const [name, value] of [
      ['empty', ''],
      ['below-minimum', '0'],
      ['above-maximum', '31'],
      ['fractional', '1.5']
    ] as const) {
      await autosave.fill(value);
      await expect(autosave).toHaveAttribute('aria-invalid', 'true');
      await expect(dialog.getByRole('alert')).toHaveText(copy.WorkspaceNumberValidation);
      await expect(writingSection).toHaveAttribute('aria-busy', 'false');
      await expectScreenshot(`autosave-invalid-${name}`, {
        ready: () => expect(writingSection).toHaveAttribute('aria-busy', 'false')
      });
    }

    await expectAccessibility('writing-invalid-dark');
    await navigation.getByRole('button', { name: copy.Appearance, exact: true }).click();
    const light = dialog.getByRole('radio', { name: copy.Light, exact: true });

    await light.click();
    await expect(light).toBeChecked();
    await expect(light).toBeEnabled();
    await writing.click();
    await autosave.fill('1.5');
    await expect(autosave).toHaveAttribute('aria-invalid', 'true');
    await expectScreenshot('autosave-invalid-fractional', {
      ready: () => expect(autosave).toHaveAttribute('aria-invalid', 'true')
    });
    await expectAccessibility('writing-invalid-light');

    for (const value of ['1', '30', '8']) {
      await autosave.fill(value);
      await expect(autosave).toHaveAttribute('aria-invalid', 'false');

      await expect(writingSection).toHaveAttribute('aria-busy', 'false');
      await expect(autosave).toBeEnabled();
      await expect(dialog.getByRole('status')).toHaveCount(0);
      await expectScreenshot(`autosave-saved-${value}`, {
        ready: () => expect(autosave).toHaveValue(value)
      });
    }

    for (const [name, value] of [
      ['empty', ''],
      ['negative', '-1'],
      ['below-minimum', '13'],
      ['above-maximum', '25'],
      ['fractional', '14.5']
    ] as const) {
      await font.fill(value);
      await expect(font).toHaveAttribute('aria-invalid', 'true');
      await expect(dialog.getByRole('alert')).toHaveText(copy.WorkspaceNumberValidation);
      await expect(fontSection).toHaveAttribute('aria-busy', 'false');
      await expectScreenshot(`editor-font-invalid-${name}`, {
        ready: () => expect(font).toHaveAttribute('aria-invalid', 'true')
      });
    }

    for (const value of ['14', '24']) {
      await font.fill(value);
      await expect(font).toHaveAttribute('aria-invalid', 'false');
      await expect(dialog.getByRole('alert')).toHaveCount(0);

      await expect(fontSection).toHaveAttribute('aria-busy', 'false');
      await expect(font).toBeEnabled();
      await expectScreenshot(`editor-font-saved-${value}`, {
        ready: () => expect(font).toHaveValue(value)
      });
    }

    for (const [name, control, checked] of [
      ['spellcheck-off', spellcheck, false],
      ['expand-pages-on', expand, true]
    ] as const) {
      await control.press('Space');
      await expect(control).toBeChecked({ checked });
      await expect(control).toBeEnabled();
      await expectScreenshot(name, {
        ready: () => expect(control).toBeChecked({ checked })
      });
    }

    await dialog.getByRole('button', { name: copy.Close }).click();
    await expect(editor).toHaveAttribute('spellcheck', 'false');
    await expect(editor).toHaveCSS('font-size', '24px');
    const followup = 'Enter starts a second paragraph.';

    await editor.fill('');
    await expect(editor).toHaveText('');
    await page.keyboard.insertText(draft);
    await expect(editor).toHaveText(draft);
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(followup);
    await expect(editor.locator('p')).toHaveText([draft, followup]);
    await expect(saved).toBeVisible({ timeout: 12_000 });
    await expectScreenshot('editor-saves-paragraph', {
      ready: () => expect(saved).toBeVisible()
    });

    const pageText = 'Field observation report';

    await rpc.client.notes.postMessage({
      noteId: id,
      format: 'document',
      requestReply: false,
      text: pageText
    });
    const openHistoricalPage = async () => {
      await page.getByRole('button', { name: copy.NoteActions, exact: true }).click();
      await page
        .getByRole('complementary', { name: copy.NoteContextPanel })
        .getByRole('button', { name: copy.NoteHistory, exact: true })
        .click();
      await page.locator('.workspace-desk-page').filter({ hasText: pageText }).click();
      await expect(editor).toBeVisible();
    };

    await openHistoricalPage();
    await expect(editor).toHaveCSS('font-size', '24px');
    await expect(
      page.getByRole('button', { name: copy.NoteRestoreEditor, exact: true })
    ).toBeVisible();
    await expectScreenshot('expanded-page-large-editor-font', {
      ready: () => expect(editor).toHaveCSS('font-size', '24px')
    });

    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await writing.click();
    await expect(font).toHaveValue('24');
    await expect(autosave).toHaveValue('8');

    for (const [name, control, checked] of [
      ['spellcheck-on', spellcheck, true],
      ['expand-pages-off', expand, false]
    ] as const) {
      await control.click();
      await expect(control).toBeChecked({ checked });
      await expect(control).toBeEnabled();
      await expectScreenshot(name, {
        ready: () => expect(control).toBeChecked({ checked })
      });
    }

    await expect(spellcheck).toBeChecked();
    await expect(expand).not.toBeChecked();
    await expectScreenshot('writing-behaviors-restored', {
      ready: () => expect(expand).not.toBeChecked()
    });
    await dialog.getByRole('button', { name: copy.Close }).click();
    await page.reload();
    await expect(editor).toHaveAttribute('spellcheck', 'true');
    await expect(editor.locator('p')).toHaveText([draft, followup]);
    await openHistoricalPage();
    await expect(editor).toHaveCSS('font-size', '24px');
    await expect(
      page.getByRole('button', { name: copy.NoteExpandEditor, exact: true })
    ).toBeVisible();
    await expectScreenshot('unexpanded-page-after-reload', {
      ready: () => expect(editor).toBeVisible()
    });
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await writing.click();
    await expect(autosave).toHaveValue('8');
    await expect(font).toHaveValue('24');
    await expect(spellcheck).toBeChecked();
    await expect(expand).not.toBeChecked();
    await expectScreenshot('writing-persisted', {
      ready: () => expect(autosave).toHaveValue('8')
    });
    await expectAccessibility('writing-persisted');
  }
);

test('Sidebar settings apply density and time display to all saved notes', async ({
  page,
  rpc,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  const subject = await rpc.client.projects.create({ name: 'Biology' });
  const field = await rpc.client.notes.create({ title: 'Field observations' });
  const reading = await rpc.client.notes.create({ title: 'Reading list' });
  const memberships = [field, reading].map((note) => ({
    projectId: subject.id,
    noteId: note.id
  }));

  await page.goto('/notes');
  const rows = page
    .getByRole('navigation', { name: copy.Notes, exact: true })
    .getByRole('link', { name: /Field observations|Reading list/ });
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const sidebar = dialog
    .getByRole('navigation', { name: copy.Settings })
    .getByRole('button', { name: copy.SettingsSidebar, exact: true });
  const openSettings = async () => {
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await sidebar.click();
  };

  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute('data-layout', 'detailed');
  await expect(rows.last()).toHaveAttribute('data-layout', 'detailed');
  await expectScreenshot('comfortable-note-list', {
    ready: () => expect(rows).toHaveCount(2)
  });

  for (const membership of memberships) await rpc.client.projects.addNote(membership);

  await page.goto('/projects/' + subject.id + '/notes');
  // Inside a subject the switcher names the subject, so each row names the note kind.
  const switcher = page.getByRole('combobox', { name: 'Biology', exact: true });

  await expect(rows).toHaveCount(2);
  await expect(switcher).toBeVisible();
  await expect(rows.first().locator('.study-note-meta')).toContainText(copy.NoteEntryNote);
  await expect(rows.last().locator('time')).toBeVisible();
  await expectScreenshot('subject-note-list', {
    ready: () => expect(rows.first().locator('.study-note-meta')).toContainText(copy.NoteEntryNote)
  });

  for (const membership of memberships) await rpc.client.projects.removeNote(membership);

  await page.goto('/notes');

  await openSettings();
  const density = dialog.getByRole('combobox', { name: copy.WorkspaceDensity, exact: true });
  const time = dialog.getByRole('combobox', { name: copy.WorkspaceTimeFormat, exact: true });

  for (const [select, value] of [
    [density, copy.WorkspaceCompact],
    [time, copy.WorkspaceAbsoluteTime]
  ] as const) {
    await select.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(select).toHaveText(value);
    await expect(select).toBeEnabled();
  }

  await dialog.getByRole('button', { name: copy.Close }).click();
  await expect(rows.first()).toHaveAttribute('data-layout', 'compact');
  await expect(rows.last()).toHaveAttribute('data-layout', 'compact');
  const timestamp = rows.first().locator('time');

  await expect(timestamp).toHaveText((await timestamp.getAttribute('title')) ?? '');
  await expectScreenshot('compact-note-list', {
    ready: () => expect(rows.first()).toHaveAttribute('data-layout', 'compact')
  });

  await page.reload();
  await expect(rows.first()).toHaveAttribute('data-layout', 'compact');
  await expect(rows.last()).toHaveAttribute('data-layout', 'compact');
  await openSettings();
  await expect(density).toHaveText(copy.WorkspaceCompact);
  await expect(time).toHaveText(copy.WorkspaceAbsoluteTime);
  await expectScreenshot('sidebar-persisted', {
    ready: () => expect(time).toHaveText(copy.WorkspaceAbsoluteTime)
  });
  await expectAccessibility('sidebar-persisted');
});

test('Compact sidebar navigation keeps all shortcuts in one row and survives reload', async ({
  page,
  expect,
  expectScreenshot
}) => {
  await page.goto('/notes');
  const navigation = page.locator('#study-sidebar-navigation');
  const settings = page.getByRole('button', { name: copy.Settings, exact: true });
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const toggle = dialog.getByRole('switch', { name: copy.SidebarCompactNavigation });
  const close = dialog.getByRole('button', { name: copy.Close });
  const openSidebarSettings = async () => {
    await settings.press('Enter');
    await dialog.getByRole('button', { name: copy.SettingsSidebar, exact: true }).click();
  };

  await expect(navigation).toHaveCSS('flex-direction', 'column');
  await expectScreenshot('vertical-navigation', {
    ready: () => expect(navigation).toHaveCSS('flex-direction', 'column')
  });
  await openSidebarSettings();
  await expect(toggle).not.toBeChecked();
  await toggle.press('Space');
  await expect(toggle).toBeChecked();
  await close.click();
  await expect(navigation).toHaveCSS('flex-direction', 'row');
  await expect(settings).toBeFocused();

  const shortcuts = [copy.Notes, copy.UploadedMaterials, copy.Practice, copy.Assistant].map(
    (name) => navigation.getByRole('link', { name, exact: true })
  );

  await expectScreenshot('compact-navigation', {
    ready: () =>
      expect
        .poll(async () => {
          const boxes = await Promise.all(
            [...shortcuts, settings].map((item) => item.boundingBox())
          );
          const settingsBox = boxes.at(-1);

          return !!settingsBox && boxes.every((box) => box?.y === settingsBox.y);
        })
        .toBe(true)
  });
  await page.reload();
  await expect(navigation).toHaveCSS('flex-direction', 'row');
  await navigation.getByRole('link', { name: copy.Practice, exact: true }).press('Enter');
  await expect(page).toHaveURL(/\/practice$/);

  await openSidebarSettings();
  await expect(toggle).toBeChecked();
  await toggle.press('Space');
  await expect(toggle).not.toBeChecked();
  await close.click();
  await page.reload();
  await expect(navigation).toHaveCSS('flex-direction', 'column');
});

test('Reading settings reject invalid font sizes and persist every export format', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const reading = dialog
    .getByRole('navigation', { name: copy.Settings })
    .getByRole('button', { name: copy.WorkspaceReadingTitle, exact: true });

  await reading.click();
  const font = dialog.getByRole('spinbutton', { name: copy.WorkspaceReaderFont, exact: true });
  const section = font.locator('xpath=ancestor::section[1]');
  const format = dialog.getByRole('combobox', { name: copy.WorkspaceExportFormat, exact: true });

  await expect(font).toHaveValue('16');
  await expect(section).toHaveAttribute('aria-busy', 'false');
  await expect(format).toHaveText(copy.ExportAidJson);
  await expectScreenshot('reading-defaults', {
    ready: () => expect(font).toHaveValue('16')
  });

  for (const [name, value] of [
    ['empty', ''],
    ['negative', '-1'],
    ['below-minimum', '13'],
    ['above-maximum', '25'],
    ['fractional', '14.5']
  ] as const) {
    await font.fill(value);
    await expect(font).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('alert')).toHaveText(copy.WorkspaceNumberValidation);
    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expectScreenshot(`reader-font-invalid-${name}`, {
      ready: () => expect(font).toHaveAttribute('aria-invalid', 'true')
    });
  }

  await expectAccessibility('reading-invalid-font');

  for (const value of ['14', '24', '20']) {
    await font.fill(value);
    await expect(font).toHaveAttribute('aria-invalid', 'false');
    await expect(dialog.getByRole('alert')).toHaveCount(0);

    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expect(font).toBeEnabled();
    await expectScreenshot(`reader-font-saved-${value}`, {
      ready: () => expect(font).toHaveValue(value)
    });
  }

  await format.click();
  await expect(page.getByRole('option')).toHaveText([copy.ExportAidJson, copy.ExportCsv]);
  await expectScreenshot('export-format-options', {
    ready: () => expect(page.getByRole('option')).toHaveCount(2)
  });
  await format.press('Escape');

  for (const [name, label] of [
    ['csv', copy.ExportCsv],
    ['page-json', copy.ExportAidJson]
  ] as const) {
    await format.click();
    await page.getByRole('option', { name: label, exact: true }).click();
    await expect(format).toHaveText(label);
    await expect(format).toBeEnabled();
    await expectScreenshot(`export-format-${name}`, {
      ready: () => expect(format).toHaveText(label)
    });
    await dialog.getByRole('button', { name: copy.Close }).click();
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await reading.click();
    await expect(format).toHaveText(label);
    await expect(font).toHaveValue('20');
    await expect(section).toHaveAttribute('aria-busy', 'false');
  }

  await expectScreenshot('reading-persisted', {
    ready: () => expect(font).toHaveValue('20')
  });
  await expectAccessibility('reading-persisted');
});

test('Automation settings persist detail conversion and automatic behavior', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const automation = dialog
    .getByRole('navigation', { name: copy.Settings })
    .getByRole('button', { name: copy.SettingsAiBehavior, exact: true });

  await automation.click();
  const detail = dialog.getByRole('combobox', { name: copy.WorkspaceAiDetail, exact: true });
  const conversion = dialog.getByRole('combobox', {
    name: copy.WorkspaceConversionMode,
    exact: true
  });
  const strategy = dialog.getByRole('combobox', {
    name: copy.WorkspaceConversionStrategy,
    exact: true
  });
  const titles = dialog.getByRole('switch', { name: copy.WorkspaceAutoTitles, exact: true });
  const answers = dialog.getByRole('switch', {
    name: copy.WorkspaceAutoAnswerQuestions,
    exact: true
  });

  await expect(detail).toHaveText(copy.NoteDetailBalanced);
  await expect(conversion).toHaveText(copy.WorkspaceConversionManual);
  await expect(strategy).toHaveText(copy.ConversionChatGpt);
  await expect(strategy).toBeDisabled();
  await expect(titles).not.toBeChecked();
  await expect(answers).not.toBeChecked();
  await expectScreenshot('automation-defaults', {
    ready: () => expect(strategy).toHaveText(copy.ConversionChatGpt)
  });

  for (const [name, select, labels] of [
    ['detail', detail, [copy.NoteDetailBrief, copy.NoteDetailDetailed, copy.NoteDetailBalanced]],
    ['conversion', conversion, [copy.WorkspaceConversionAutomatic, copy.WorkspaceConversionManual]]
  ] as const) {
    for (const [index, label] of labels.entries()) {
      await select.click();
      await expect(page.getByRole('option')).toHaveCount(labels.length);
      await expectScreenshot(`automation-${name}-options-${index}`, {
        ready: () => expect(page.getByRole('option', { name: label, exact: true })).toBeVisible()
      });
      await page.getByRole('option', { name: label, exact: true }).click();
      await expect(select).toHaveText(label);
      await expect(select).toBeEnabled();
      await expectScreenshot(`automation-${name}-saved-${index}`, {
        ready: () => expect(select).toHaveText(label)
      });
      await dialog.getByRole('button', { name: copy.Close }).click();
      await page.reload();
      await page.getByRole('button', { name: copy.Settings, exact: true }).click();
      await automation.click();
      await expect(select).toHaveText(label);
      await expect(strategy).toHaveText(copy.ConversionChatGpt);
      await expect(strategy).toBeDisabled();
    }
  }

  for (const checked of [true, false]) {
    for (const [name, toggle] of [
      ['titles', titles],
      ['answers', answers]
    ] as const) {
      await toggle.press('Space');
      await expect(toggle).toBeChecked({ checked });
      await expect(toggle).toBeEnabled();
      await expectScreenshot(`automatic-${name}-${checked ? 'on' : 'off'}`, {
        ready: () => expect(toggle).toBeChecked({ checked })
      });
    }

    await dialog.getByRole('button', { name: copy.Close }).click();
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await automation.click();
    await expect(titles).toBeChecked({ checked });
    await expect(answers).toBeChecked({ checked });
    await expectScreenshot(`automation-persisted-${checked ? 'on' : 'off'}`, {
      ready: () => expect(answers).toBeChecked({ checked })
    });
  }

  await expectAccessibility('automation-persisted');
});

test('Flashcards settings validate daily limits and persist review preferences', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.Flashcards, exact: true }).click();
  const limit = dialog.getByRole('spinbutton', { name: copy.StudySettingsNewCards, exact: true });
  const section = limit.locator('xpath=ancestor::section[1]');

  await expect(limit).toHaveValue('20');
  await expect(section).toHaveAttribute('aria-busy', 'false');
  await expectScreenshot('flashcards-default', {
    ready: () => expect(limit).toHaveValue('20')
  });

  for (const [index, invalid] of ['', '-1', '10001', '1.5'].entries()) {
    await limit.fill(invalid);
    await expect(limit).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('alert')).toHaveText(copy.StudySettingsNewCardsValidation);
    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expectScreenshot(`flashcards-invalid-${index}`, {
      ready: () => expect(limit).toHaveAttribute('aria-invalid', 'true')
    });
  }

  await expectAccessibility('flashcards-invalid');

  for (const value of ['0', '10000', '35']) {
    await limit.fill(value);
    await expect(limit).toHaveAttribute('aria-invalid', 'false');
    await expect(dialog.getByRole('alert')).toHaveCount(0);

    await expectScreenshot(`flashcards-draft-${value}`, {
      ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
    });

    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expect(limit).toBeEnabled();
    await expectScreenshot(`flashcards-saved-${value}`, {
      ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
    });
  }

  await limit.fill('99');
  await expect(section).toHaveAttribute('aria-busy', 'false');

  await expectScreenshot('flashcards-autosaved', {
    ready: () => expect(limit).toHaveValue('99')
  });
  await dialog.getByRole('button', { name: copy.Close }).click();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.Flashcards, exact: true }).click();
  await expect(limit).toHaveValue('99');
  await expectScreenshot('flashcards-reopened', {
    ready: () => expect(limit).toHaveValue('99')
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.Flashcards, exact: true }).click();
  await expect(limit).toHaveValue('99');
  await expect(section).toHaveAttribute('aria-busy', 'false');
  await expectScreenshot('flashcards-reloaded', {
    ready: () => expect(limit).toHaveValue('99')
  });
  // Capture readiness settles reloaded theme painting before Axe reads inherited text fill.
  await expectAccessibility('flashcards-reloaded');
  await limit.fill('20');

  await expect(section).toHaveAttribute('aria-busy', 'false');
  await expect(limit).toBeEnabled();
  await expectScreenshot('flashcards-restored', {
    ready: () => expect(limit).toHaveValue('20')
  });
});

test('Performance settings validate and persist independent concurrency limits', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.SettingsPerformance, exact: true }).click();
  const rows = [
    {
      name: copy.PerformanceSettingsParallel,
      initial: '2',
      invalid: ['', '0', '9', '1.5'],
      valid: ['1', '8', '3'],
      error: copy.PerformanceSettingsParallelValidation
    },
    {
      name: copy.PerformanceSettingsQueue,
      initial: '16',
      invalid: ['', '-1', '65', '2.5'],
      valid: ['0', '64', '9'],
      error: copy.PerformanceSettingsQueueValidation
    }
  ];

  await expectScreenshot('performance-defaults', {
    ready: () =>
      expect(
        dialog.getByRole('spinbutton', { name: copy.PerformanceSettingsParallel, exact: true })
      ).toHaveValue('2')
  });

  for (const [rowIndex, row] of rows.entries()) {
    const input = dialog.getByRole('spinbutton', { name: row.name, exact: true });
    const section = input.locator('xpath=ancestor::section[1]');

    await expect(input).toHaveValue(row.initial);
    await expect(section).toHaveAttribute('aria-busy', 'false');

    for (const [index, invalid] of row.invalid.entries()) {
      await input.fill(invalid);
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(dialog.getByRole('alert')).toHaveText(row.error);
      await expect(section).toHaveAttribute('aria-busy', 'false');
      await expectScreenshot(`performance-${rowIndex}-invalid-${index}`, {
        ready: () => expect(input).toHaveAttribute('aria-invalid', 'true')
      });
    }

    for (const value of row.valid) {
      await input.fill(value);
      await expect(input).toHaveAttribute('aria-invalid', 'false');
      await expect(dialog.getByRole('alert')).toHaveCount(0);

      await expectScreenshot(`performance-${rowIndex}-draft-${value}`, {
        ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
      });

      await expect(section).toHaveAttribute('aria-busy', 'false');
      await expect(input).toBeEnabled();
      await expectScreenshot(`performance-${rowIndex}-saved-${value}`, {
        ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
      });
    }
  }

  await expectAccessibility('performance-saved');
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.SettingsPerformance, exact: true }).click();
  await expect(
    dialog.getByRole('spinbutton', { name: copy.PerformanceSettingsParallel, exact: true })
  ).toHaveValue('3');
  await expect(
    dialog.getByRole('spinbutton', { name: copy.PerformanceSettingsQueue, exact: true })
  ).toHaveValue('9');
  await expectScreenshot('performance-reloaded', {
    ready: () =>
      expect(
        dialog.getByRole('spinbutton', { name: copy.PerformanceSettingsQueue, exact: true })
      ).toHaveValue('9')
  });

  for (const [index, row] of rows.entries()) {
    const input = dialog.getByRole('spinbutton', { name: row.name, exact: true });
    const section = input.locator('xpath=ancestor::section[1]');

    await input.fill(row.initial);

    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expect(input).toBeEnabled();
    await expectScreenshot(`performance-restored-${index}`, {
      ready: () => expect(input).toHaveValue(row.initial)
    });
  }
});

test(
  'Custom instructions validate save and reset every task draft',
  { tag: '@long' },
  async ({ page, expectScreenshot, expectAccessibility, expect }) => {
    await page.goto('/notes');
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.Settings });
    const navigation = dialog.getByRole('navigation', { name: copy.Settings });

    await navigation.getByRole('button', { name: copy.AgentRulesTitle, exact: true }).click();
    const task = dialog.getByRole('combobox', { name: copy.AgentRulesTask, exact: true });
    const section = task.locator('xpath=ancestor::section[1]');
    const useDefault = dialog.getByRole('button', { name: copy.AgentRulesUseDefault, exact: true });
    const tasks = [
      copy.AgentRulesPages,
      copy.AgentRulesTitles,
      copy.AgentRulesReplies,
      copy.AgentRulesQuizzes,
      copy.AgentRulesFlashcards,
      copy.AgentRulesGrading,
      copy.AgentRulesTranscription,
      copy.AgentRulesQuestionDetection
    ];
    const pages = dialog.getByRole('textbox', { name: copy.AgentRulesPages, exact: true });

    await expect(pages).toHaveValue('');
    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expect(useDefault).toBeDisabled();
    await expectScreenshot('instructions-default', {
      ready: () => expect(pages).toHaveValue('')
    });
    await task.click();
    await expect(page.getByRole('option')).toHaveCount(8);
    await expectScreenshot('instructions-task-options', {
      ready: () =>
        expect(
          page.getByRole('option', { name: copy.AgentRulesQuestionDetection, exact: true })
        ).toBeVisible()
    });
    await task.press('Escape');
    await pages.fill('Instruction that persists automatically.');

    await expectScreenshot('instructions-autosaved', {
      ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
    });
    await dialog.getByRole('button', { name: copy.Close }).click();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await navigation.getByRole('button', { name: copy.AgentRulesTitle, exact: true }).click();
    await expect(pages).toHaveValue('Instruction that persists automatically.');
    await expectScreenshot('instructions-reopened', {
      ready: () => expect(pages).toHaveValue('Instruction that persists automatically.')
    });
    await expect(pages).toHaveAttribute('maxlength', String(maxAgentRuleLength));
    await pages.fill('x'.repeat(maxAgentRuleLength + 1));
    await expect(pages).toHaveValue('x'.repeat(maxAgentRuleLength));
    await pages.press('End');
    await pages.press('y');
    await expect(pages).toHaveValue('x'.repeat(maxAgentRuleLength));
    await expectScreenshot('instructions-max-length', {
      ready: () => expect(pages).toHaveValue('x'.repeat(maxAgentRuleLength))
    });

    for (const [index, title] of tasks.entries()) {
      await task.click();
      await page.getByRole('option', { name: title, exact: true }).click();
      await expect(task).toHaveText(title);
      const editor = dialog.getByRole('textbox', { name: title, exact: true });

      await editor.fill(
        `Prefer concise examples for ${title}.\nKeep this task-specific instruction ${index}.`
      );

      await expect(useDefault).toBeEnabled();
      await expectScreenshot(`instructions-draft-${index}`, {
        ready: () =>
          expect(editor).toHaveValue(
            `Prefer concise examples for ${title}.\nKeep this task-specific instruction ${index}.`
          )
      });
    }

    await task.click();
    await page.getByRole('option', { name: copy.AgentRulesPages, exact: true }).click();
    await expect(pages).toHaveValue(
      `Prefer concise examples for ${copy.AgentRulesPages}.\nKeep this task-specific instruction 0.`
    );

    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expectScreenshot('instructions-saved', {
      ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
    });
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await navigation
      .getByRole('button', { name: copy.PracticeStudyNotesTitle, exact: true })
      .click();
    await expect(task).toHaveCount(0);
    await expectScreenshot('study-notes-instructions', {
      ready: () =>
        expect(pages).toHaveValue(
          `Prefer concise examples for ${copy.AgentRulesPages}.\nKeep this task-specific instruction 0.`
        )
    });
    await navigation.getByRole('button', { name: copy.AgentRulesTitle, exact: true }).click();

    for (const [index, title] of tasks.entries()) {
      await task.click();
      await page.getByRole('option', { name: title, exact: true }).click();
      await expect(task).toHaveText(title);
      const editor = dialog.getByRole('textbox', { name: title, exact: true });

      await expect(editor).toHaveValue(
        `Prefer concise examples for ${title}.\nKeep this task-specific instruction ${index}.`
      );

      await expect(section).toHaveAttribute('aria-busy', 'false');

      await expectScreenshot(`instructions-reloaded-${index}`, {
        ready: () =>
          expect(editor).toHaveValue(
            `Prefer concise examples for ${title}.\nKeep this task-specific instruction ${index}.`
          )
      });
      await useDefault.click();
      await expect(editor).toHaveValue('');
      await expect(useDefault).toBeDisabled();

      await expectScreenshot(`instructions-default-draft-${index}`, {
        ready: () => expect(editor).toHaveValue('')
      });
    }

    await expect(section).toHaveAttribute('aria-busy', 'false');
    await expectScreenshot('instructions-defaults-saved', {
      ready: () => expect(section).toHaveAttribute('aria-busy', 'false')
    });
    await expectAccessibility('instructions-restored');
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await navigation.getByRole('button', { name: copy.AgentRulesTitle, exact: true }).click();

    for (const [index, title] of tasks.entries()) {
      await task.click();
      await page.getByRole('option', { name: title, exact: true }).click();
      await expect(task).toHaveText(title);
      const editor = dialog.getByRole('textbox', { name: title, exact: true });

      await expect(editor).toHaveValue('');
      await expect(useDefault).toBeDisabled();
      await expect(section).toHaveAttribute('aria-busy', 'false');
      await expectScreenshot(`instructions-default-reloaded-${index}`, {
        ready: () => expect(editor).toHaveValue('')
      });
    }
  }
);

test(
  'Quiz settings persist every generation and shuffle option',
  { tag: '@long' },
  async ({ page, expectScreenshot, expectAccessibility, expect }) => {
    await page.goto('/notes');
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.Settings });
    const navigation = dialog.getByRole('navigation', { name: copy.Settings });

    await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
    const feedback = dialog.getByRole('combobox', {
      name: copy.PracticeFeedbackTiming,
      exact: true
    });
    const count = dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true });
    const kind = dialog.getByRole('combobox', { name: copy.QuizQuestionKind, exact: true });
    const choices = dialog.getByRole('combobox', { name: copy.QuizGenerateChoices, exact: true });
    const difficulty = dialog.getByRole('combobox', { name: copy.QuizDifficulty, exact: true });
    const shuffleQuestions = dialog.getByRole('switch', {
      name: copy.QuizShuffleQuestions,
      exact: true
    });
    const shuffleChoices = dialog.getByRole('switch', {
      name: copy.QuizShuffleChoices,
      exact: true
    });

    await expect(feedback).toHaveText(copy.PracticeFeedbackAtEnd);
    await expect(count).toHaveText('10');
    await expect(kind).toHaveText(copy.QuizKindAll);
    await expect(choices).toHaveText('4');
    await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
    await expect(shuffleQuestions).not.toBeChecked();
    await expect(shuffleChoices).toBeChecked();
    await expectScreenshot('quiz-defaults', {
      ready: () => expect(count).toBeEnabled()
    });
    const selects = [
      { control: count, values: ['1', '7', '10', '6'] },
      {
        control: kind,
        values: [
          copy.QuestionChoice,
          copy.QuestionOpen,
          copy.PracticeFillBlank,
          copy.PracticeOrdering,
          copy.PracticeMatching,
          copy.PracticeTrueFalse,
          copy.QuizKindAll
        ]
      },
      { control: choices, values: ['2', '3', '5', '6', '4'] },
      {
        control: difficulty,
        values: [
          copy.QuizDifficultyEasy,
          copy.QuizDifficultyChallenging,
          copy.QuizDifficultyBalanced
        ]
      },
      {
        control: feedback,
        values: [
          copy.PracticeFeedbackImmediately,
          copy.PracticeFeedbackAtEnd,
          copy.PracticeFeedbackImmediately
        ]
      }
    ];

    for (const [controlIndex, selection] of selects.entries()) {
      await selection.control.click();
      await expect(page.getByRole('listbox')).toBeVisible();
      await expectScreenshot(`quiz-options-${controlIndex}`, {
        ready: () => expect(page.getByRole('listbox')).toBeVisible()
      });
      await selection.control.press('Escape');

      for (const [index, value] of selection.values.entries()) {
        await selection.control.click();
        const popup = page.locator('.study-select-popup[data-open]');

        await expect(popup).toHaveCSS('opacity', '1');
        await popup.getByRole('option', { name: value, exact: true }).click();
        await expect(selection.control).toHaveText(value);
        await expect(selection.control).toBeEnabled();
        await expectScreenshot(`quiz-selection-${controlIndex}-${index}`, {
          ready: () => expect(selection.control).toBeEnabled()
        });
      }
    }

    for (const [index, toggle] of [shuffleQuestions, shuffleChoices].entries()) {
      const initiallyChecked = index === 1;

      for (const [transition, checked] of [
        !initiallyChecked,
        initiallyChecked,
        !initiallyChecked
      ].entries()) {
        await toggle.press('Space');
        await expect(toggle).toBeChecked({ checked });
        await expect(toggle).toBeEnabled();
        await expectScreenshot(`quiz-toggle-${index}-${transition}`, {
          ready: () => expect(toggle).toBeChecked({ checked })
        });
      }
    }

    await expectAccessibility('quiz-saved');
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
    await expect(feedback).toHaveText(copy.PracticeFeedbackImmediately);
    await expect(count).toHaveText('6');
    await expect(kind).toHaveText(copy.QuizKindAll);
    await expect(choices).toHaveText('4');
    await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
    await expect(shuffleQuestions).toBeChecked();
    await expect(shuffleChoices).not.toBeChecked();
    await expectScreenshot('quiz-reloaded', {
      ready: () => expect(shuffleChoices).not.toBeChecked()
    });
    await count.click();
    await page.getByRole('option', { name: '10', exact: true }).click();
    await expect(count).toBeEnabled();
    await expectScreenshot('quiz-count-restored', {
      ready: () => expect(count).toHaveText('10')
    });
    await shuffleQuestions.click();
    await expect(shuffleQuestions).not.toBeChecked();
    await expect(shuffleQuestions).toBeEnabled();
    await expectScreenshot('quiz-question-order-restored', {
      ready: () => expect(shuffleQuestions).not.toBeChecked()
    });
    await shuffleChoices.click();
    await expect(shuffleChoices).toBeChecked();
    await expect(shuffleChoices).toBeEnabled();
    await expectScreenshot('quiz-choice-order-restored', {
      ready: () => expect(shuffleChoices).toBeChecked()
    });
  }
);

test('Fill blank settings persist independent generation preferences', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.PracticeFillBlank, exact: true }).click();
  const count = dialog.getByRole('combobox', {
    name: copy.PracticeSettingsQuestionCount,
    exact: true
  });
  const difficulty = dialog.getByRole('combobox', { name: copy.QuizDifficulty, exact: true });

  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expect(dialog.getByRole('combobox')).toHaveCount(2);
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expectScreenshot('fill-blank-defaults', {
    ready: () => expect(count).toBeEnabled()
  });
  await count.click();
  await expect(page.getByRole('option')).toHaveCount(10);
  await expectScreenshot('fill-blank-count-options', {
    ready: () => expect(page.getByRole('option', { name: '1', exact: true })).toBeVisible()
  });
  await count.press('Escape');

  for (const value of ['1', '10', '2']) {
    await count.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(count).toHaveText(value);
    await expect(count).toBeEnabled();
    await expectScreenshot(`fill-blank-count-${value}`, {
      ready: () => expect(count).toBeEnabled()
    });
  }

  await difficulty.click();
  await expect(page.getByRole('option')).toHaveCount(3);
  await expectScreenshot('fill-blank-difficulty-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.QuizDifficultyEasy, exact: true })).toBeVisible()
  });
  await difficulty.press('Escape');

  for (const [index, value] of [
    copy.QuizDifficultyEasy,
    copy.QuizDifficultyBalanced,
    copy.QuizDifficultyChallenging
  ].entries()) {
    await difficulty.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(difficulty).toHaveText(value);
    await expect(difficulty).toBeEnabled();
    await expectScreenshot(`fill-blank-difficulty-${index}`, {
      ready: () => expect(difficulty).toBeEnabled()
    });
  }

  await expectAccessibility('fill-blank-saved');
  await dialog.getByRole('button', { name: copy.Close }).click();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeFillBlank, exact: true }).click();
  await expect(count).toHaveText('2');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('fill-blank-reopened', {
    ready: () => expect(count).toHaveText('2')
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeFillBlank, exact: true }).click();
  await expect(count).toHaveText('2');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('fill-blank-reloaded', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyChallenging)
  });
  await navigation.getByRole('button', { name: copy.PracticeOrdering, exact: true }).click();
  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('fill-blank-other-mode-unchanged', {
    ready: () => expect(count).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
  await expect(
    dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
  ).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('fill-blank-quiz-unchanged', {
    ready: () =>
      expect(
        dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
      ).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.PracticeFillBlank, exact: true }).click();
  await count.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(count).toBeEnabled();
  await expectScreenshot('fill-blank-count-restored', {
    ready: () => expect(count).toHaveText('10')
  });
  await difficulty.click();
  await page.getByRole('option', { name: copy.QuizDifficultyBalanced, exact: true }).click();
  await expect(difficulty).toBeEnabled();
  await expectScreenshot('fill-blank-difficulty-restored', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyBalanced)
  });
});

test('Ordering settings customize generation independently and survive reload', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.PracticeOrdering, exact: true }).click();
  const count = dialog.getByRole('combobox', {
    name: copy.PracticeSettingsQuestionCount,
    exact: true
  });
  const difficulty = dialog.getByRole('combobox', { name: copy.QuizDifficulty, exact: true });

  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expect(dialog.getByRole('combobox')).toHaveCount(2);
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expectScreenshot('ordering-defaults', {
    ready: () => expect(count).toBeEnabled()
  });
  await count.click();
  await expect(page.getByRole('option')).toHaveCount(10);
  await expectScreenshot('ordering-count-options', {
    ready: () => expect(page.getByRole('option', { name: '1', exact: true })).toBeVisible()
  });
  await count.press('Escape');

  for (const value of ['1', '10', '3']) {
    await count.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(count).toHaveText(value);
    await expect(count).toBeEnabled();
    await expectScreenshot(`ordering-count-${value}`, {
      ready: () => expect(count).toBeEnabled()
    });
  }

  await difficulty.click();
  await expect(page.getByRole('option')).toHaveCount(3);
  await expectScreenshot('ordering-difficulty-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.QuizDifficultyEasy, exact: true })).toBeVisible()
  });
  await difficulty.press('Escape');

  for (const [index, value] of [
    copy.QuizDifficultyEasy,
    copy.QuizDifficultyBalanced,
    copy.QuizDifficultyChallenging
  ].entries()) {
    await difficulty.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(difficulty).toHaveText(value);
    await expect(difficulty).toBeEnabled();
    await expectScreenshot(`ordering-difficulty-${index}`, {
      ready: () => expect(difficulty).toBeEnabled()
    });
  }

  await expectAccessibility('ordering-saved');
  await dialog.getByRole('button', { name: copy.Close }).click();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeOrdering, exact: true }).click();
  await expect(count).toHaveText('3');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('ordering-reopened', {
    ready: () => expect(count).toHaveText('3')
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeOrdering, exact: true }).click();
  await expect(count).toHaveText('3');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('ordering-reloaded', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyChallenging)
  });
  await navigation.getByRole('button', { name: copy.PracticeMatching, exact: true }).click();
  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('ordering-other-mode-unchanged', {
    ready: () => expect(count).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
  await expect(
    dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
  ).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('ordering-quiz-unchanged', {
    ready: () =>
      expect(
        dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
      ).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.PracticeOrdering, exact: true }).click();
  await count.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(count).toBeEnabled();
  await expectScreenshot('ordering-count-restored', {
    ready: () => expect(count).toHaveText('10')
  });
  await difficulty.click();
  await page.getByRole('option', { name: copy.QuizDifficultyBalanced, exact: true }).click();
  await expect(difficulty).toBeEnabled();
  await expectScreenshot('ordering-difficulty-restored', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyBalanced)
  });
});

test('Matching settings customize generation independently and survive reload', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.PracticeMatching, exact: true }).click();
  const count = dialog.getByRole('combobox', {
    name: copy.PracticeSettingsQuestionCount,
    exact: true
  });
  const difficulty = dialog.getByRole('combobox', { name: copy.QuizDifficulty, exact: true });

  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expect(dialog.getByRole('combobox')).toHaveCount(2);
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expectScreenshot('matching-defaults', {
    ready: () => expect(count).toBeEnabled()
  });
  await count.click();
  await expect(page.getByRole('option')).toHaveCount(10);
  await expectScreenshot('matching-count-options', {
    ready: () => expect(page.getByRole('option', { name: '1', exact: true })).toBeVisible()
  });
  await count.press('Escape');

  for (const value of ['1', '10', '4']) {
    await count.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(count).toHaveText(value);
    await expect(count).toBeEnabled();
    await expectScreenshot(`matching-count-${value}`, {
      ready: () => expect(count).toBeEnabled()
    });
  }

  await difficulty.click();
  await expect(page.getByRole('option')).toHaveCount(3);
  await expectScreenshot('matching-difficulty-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.QuizDifficultyEasy, exact: true })).toBeVisible()
  });
  await difficulty.press('Escape');

  for (const [index, value] of [
    copy.QuizDifficultyEasy,
    copy.QuizDifficultyBalanced,
    copy.QuizDifficultyChallenging
  ].entries()) {
    await difficulty.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(difficulty).toHaveText(value);
    await expect(difficulty).toBeEnabled();
    await expectScreenshot(`matching-difficulty-${index}`, {
      ready: () => expect(difficulty).toBeEnabled()
    });
  }

  await expectAccessibility('matching-saved');
  await dialog.getByRole('button', { name: copy.Close }).click();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeMatching, exact: true }).click();
  await expect(count).toHaveText('4');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('matching-reopened', {
    ready: () => expect(count).toHaveText('4')
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeMatching, exact: true }).click();
  await expect(count).toHaveText('4');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('matching-reloaded', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyChallenging)
  });
  await navigation.getByRole('button', { name: copy.PracticeTrueFalse, exact: true }).click();
  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('matching-other-mode-unchanged', {
    ready: () => expect(count).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
  await expect(
    dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
  ).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('matching-quiz-unchanged', {
    ready: () =>
      expect(
        dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
      ).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.PracticeMatching, exact: true }).click();
  await count.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(count).toBeEnabled();
  await expectScreenshot('matching-count-restored', {
    ready: () => expect(count).toHaveText('10')
  });
  await difficulty.click();
  await page.getByRole('option', { name: copy.QuizDifficultyBalanced, exact: true }).click();
  await expect(difficulty).toBeEnabled();
  await expectScreenshot('matching-difficulty-restored', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyBalanced)
  });
});

test('True or false settings customize generation independently and survive reload', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation', { name: copy.Settings });

  await navigation.getByRole('button', { name: copy.PracticeTrueFalse, exact: true }).click();
  const count = dialog.getByRole('combobox', {
    name: copy.PracticeSettingsQuestionCount,
    exact: true
  });
  const difficulty = dialog.getByRole('combobox', { name: copy.QuizDifficulty, exact: true });

  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expect(dialog.getByRole('combobox')).toHaveCount(2);
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expectScreenshot('true-false-defaults', {
    ready: () => expect(count).toBeEnabled()
  });
  await count.click();
  await expect(page.getByRole('option')).toHaveCount(10);
  await expectScreenshot('true-false-count-options', {
    ready: () => expect(page.getByRole('option', { name: '1', exact: true })).toBeVisible()
  });
  await count.press('Escape');

  for (const value of ['1', '10', '5']) {
    await count.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(count).toHaveText(value);
    await expect(count).toBeEnabled();
    await expectScreenshot(`true-false-count-${value}`, {
      ready: () => expect(count).toBeEnabled()
    });
  }

  await difficulty.click();
  await expect(page.getByRole('option')).toHaveCount(3);
  await expectScreenshot('true-false-difficulty-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.QuizDifficultyEasy, exact: true })).toBeVisible()
  });
  await difficulty.press('Escape');

  for (const [index, value] of [
    copy.QuizDifficultyEasy,
    copy.QuizDifficultyBalanced,
    copy.QuizDifficultyChallenging
  ].entries()) {
    await difficulty.click();
    await page.getByRole('option', { name: value, exact: true }).click();
    await expect(difficulty).toHaveText(value);
    await expect(difficulty).toBeEnabled();
    await expectScreenshot(`true-false-difficulty-${index}`, {
      ready: () => expect(difficulty).toBeEnabled()
    });
  }

  await expectAccessibility('true-false-saved');
  await dialog.getByRole('button', { name: copy.Close }).click();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeTrueFalse, exact: true }).click();
  await expect(count).toHaveText('5');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('true-false-reopened', {
    ready: () => expect(count).toHaveText('5')
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.PracticeTrueFalse, exact: true }).click();
  await expect(count).toHaveText('5');
  await expect(difficulty).toHaveText(copy.QuizDifficultyChallenging);
  await expectScreenshot('true-false-reloaded', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyChallenging)
  });
  await navigation.getByRole('button', { name: copy.PracticeFillBlank, exact: true }).click();
  await expect(count).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('true-false-other-mode-unchanged', {
    ready: () => expect(count).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.SettingsQuizzes, exact: true }).click();
  await expect(
    dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
  ).toHaveText('10');
  await expect(difficulty).toHaveText(copy.QuizDifficultyBalanced);
  await expectScreenshot('true-false-quiz-unchanged', {
    ready: () =>
      expect(
        dialog.getByRole('combobox', { name: copy.QuizQuestionCount, exact: true })
      ).toHaveText('10')
  });
  await navigation.getByRole('button', { name: copy.PracticeTrueFalse, exact: true }).click();
  await count.click();
  await page.getByRole('option', { name: '10', exact: true }).click();
  await expect(count).toBeEnabled();
  await expectScreenshot('true-false-count-restored', {
    ready: () => expect(count).toHaveText('10')
  });
  await difficulty.click();
  await page.getByRole('option', { name: copy.QuizDifficultyBalanced, exact: true }).click();
  await expect(difficulty).toBeEnabled();
  await expectScreenshot('true-false-difficulty-restored', {
    ready: () => expect(difficulty).toHaveText(copy.QuizDifficultyBalanced)
  });
});

test('General settings persist both languages and dismiss a replayed welcome', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.GeneralSettingsTitle, exact: true })
    .click();
  const language = dialog.getByRole('combobox', { name: copy.GeneralSettingsLanguage });

  await expect(language).toHaveText(copy.EnglishOwnName);
  await expectScreenshot('general-defaults', {
    ready: () => expect(language).toBeEnabled()
  });
  await language.click();
  await expectScreenshot('language-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.ItalianOwnName, exact: true })).toBeVisible()
  });
  await page.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  const italian = catalogs.italian;
  const localized = page.getByRole('dialog', { name: italian.Settings });
  const italianLanguage = localized.getByRole('combobox', {
    name: italian.GeneralSettingsLanguage
  });

  await expect(italianLanguage).toHaveText(italian.ItalianOwnName);
  await expect(italianLanguage).toBeEnabled();
  await page.reload();
  await page.getByRole('button', { name: italian.Settings, exact: true }).click();
  await localized
    .getByRole('navigation')
    .getByRole('button', { name: italian.GeneralSettingsTitle, exact: true })
    .click();
  await expectScreenshot('general-reloaded', {
    ready: () => expect(italianLanguage).toHaveText(italian.ItalianOwnName)
  });
  await expectAccessibility('general-italian');
  await italianLanguage.click();
  await page.getByRole('option', { name: italian.EnglishOwnName, exact: true }).click();
  await expect(language).toHaveText(copy.EnglishOwnName);
  await expect(language).toBeEnabled();
  await dialog.getByRole('button', { name: copy.ReplayOnboarding, exact: true }).click();
  const welcome = page.getByRole('dialog', { name: copy.OnboardingWelcomeTitle, exact: true });

  await expectScreenshot('replayed-welcome', {
    ready: () => expect(welcome).toBeVisible()
  });
  await welcome.getByRole('button', { name: copy.OnboardingNext, exact: true }).click();
  const replayLanguage = page.getByRole('dialog', {
    name: copy.GeneralSettingsLanguage,
    exact: true
  });

  await expect(
    replayLanguage.getByRole('combobox', { name: copy.GeneralSettingsLanguage })
  ).toHaveText(copy.EnglishOwnName);
  await replayLanguage.getByRole('button', { name: copy.Back, exact: true }).click();
  await welcome.getByRole('button', { name: copy.OnboardingSkip, exact: true }).click();
  await expect(welcome).toBeHidden();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: copy.Close, exact: true }).click();
  await page.reload();
  await expect(page.getByRole('textbox', { name: copy.NoteCompose })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Account settings expose sign in and keep provider credential drafts local', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.AiSettingsAccount, exact: true })
    .click();
  const provider = dialog.getByRole('combobox', { name: copy.AiSettingsProvider, exact: true });

  await expect(provider).toHaveText(copy.AiSettingsChatGpt);
  await expect(
    dialog.getByRole('button', { name: copy.AiSettingsSignIn, exact: true })
  ).toBeEnabled();
  await expectScreenshot('account-signed-out', {
    ready: () => expect(provider).toBeEnabled()
  });
  await provider.click();
  await expect(page.getByRole('option', { name: 'NVIDIA', exact: true })).toBeVisible();
  await expect(
    page.getByRole('option', { name: 'Alibaba Cloud Model Studio', exact: true })
  ).toBeVisible();
  const providers = (await page.getByRole('option').allTextContents()).filter(
    (name) => name !== copy.AiSettingsHuggingFace && name !== copy.AiSettingsOpenRouterAccount
  );

  await expectScreenshot('account-provider-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.AiSettingsChatGpt, exact: true })).toBeVisible()
  });
  await page.getByRole('option', { name: copy.AiSettingsChatGpt, exact: true }).click();

  await provider.click();
  await page.getByRole('option', { name: copy.AiSettingsHuggingFace, exact: true }).click();
  await expect(
    dialog.getByRole('button', { name: copy.AiSettingsHuggingFaceSignIn })
  ).toBeEnabled();

  await provider.click();
  await page.getByRole('option', { name: copy.AiSettingsOpenRouterAccount, exact: true }).click();
  await expect(dialog.getByRole('button', { name: copy.AiSettingsOpenRouterSignIn })).toBeEnabled();

  for (const name of providers.filter((name) => name !== copy.AiSettingsChatGpt)) {
    await provider.click();
    await page.getByRole('option', { name, exact: true }).click();
    const key = dialog.getByLabel(copy.AiSettingsApiKey, { exact: true });
    const save = dialog.getByRole('button', { name: copy.AiSettingsSaveKey, exact: true });

    await expect(key).toHaveValue('');
    await expect(save).toBeDisabled();
    await key.fill('   ');
    await expect(save).toBeDisabled();
    await expectScreenshot(`credential-invalid-${providers.indexOf(name)}`, {
      ready: () => expect(save).toBeDisabled()
    });
    await key.fill('unsaved-settings-credential-draft');
    await expect(save).toBeEnabled();
    await expect(key).toHaveAttribute('type', 'password');
    await expectScreenshot(`credential-draft-${providers.indexOf(name)}`, {
      ready: () => expect(save).toBeEnabled()
    });
  }

  await expectAccessibility('account-key-draft');
  await provider.click();
  await page.getByRole('option', { name: copy.AiSettingsChatGpt, exact: true }).click();
  await expect(dialog.getByLabel(copy.AiSettingsApiKey, { exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.AiSettingsAccount, exact: true })
    .click();
  await expect(provider).toHaveText(copy.AiSettingsChatGpt);
  await expect(
    dialog.getByRole('button', { name: copy.AiSettingsSignIn, exact: true })
  ).toBeEnabled();
});

test('Models settings retain all tier selections while signed out', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation');

  await navigation.getByRole('button', { name: copy.AiSettingsModels, exact: true }).click();
  const tiers = [copy.AiSettingsTiny, copy.AiSettingsMedium, copy.AiSettingsSmart];
  const selections: string[] = [];

  for (const title of tiers) {
    const choice = dialog.getByRole('button', { name: title });

    await expect(choice).toContainText('ChatGPT');
    selections.push(await choice.innerText());
  }

  await expectScreenshot('models-sign-in-required', {
    ready: () => expect(dialog.getByRole('button', { name: copy.AiSettingsSmart })).toBeVisible()
  });
  await expectAccessibility('models-signed-out');
  await dialog.getByRole('button', { name: copy.AiSettingsSmart }).click();
  const picker = page.getByRole('dialog', { name: copy.AiModelPickerTitle });

  await expect(picker.getByText(copy.AiModelNotConnected, { exact: true })).toBeVisible();
  await expectScreenshot('model-picker-sign-in-required', {
    ready: () =>
      expect(picker.getByRole('button', { name: copy.AiModelConnectFirst })).toBeEnabled()
  });
  await expectAccessibility('model-picker-signed-out');
  await picker.getByRole('button', { name: copy.AiModelConnectFirst }).click();
  await expect(picker).toBeHidden();
  await expect(
    navigation.getByRole('button', { name: copy.AiSettingsAccount, exact: true })
  ).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.AiSettingsModels, exact: true }).click();

  for (const [index, title] of tiers.entries()) {
    await expect(dialog.getByRole('button', { name: title })).toHaveText(selections[index]!, {
      useInnerText: true
    });
  }

  await expectScreenshot('models-reloaded', {
    ready: () => expect(dialog.getByRole('button', { name: copy.AiSettingsSmart })).toBeVisible()
  });
});

test('Usage settings filter and refresh real empty usage history', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.UsageTitle, exact: true })
    .click();
  const empty = dialog.getByText(copy.UsageEmpty, { exact: true });

  await expectScreenshot('usage-empty', {
    ready: () => expect(empty).toBeVisible()
  });
  const provider = dialog.getByRole('combobox', { name: copy.UsageProvider, exact: true });

  await provider.click();
  await expect(page.getByRole('option')).toHaveCount(1);
  await expectScreenshot('usage-provider-options', {
    ready: () =>
      expect(page.getByRole('option', { name: copy.UsageAllProviders, exact: true })).toBeVisible()
  });
  await page.getByRole('option', { name: copy.UsageAllProviders, exact: true }).click();

  for (const days of [1, 7, 90, 30]) {
    const label = days === 1 ? copy.UsagePastDay : copy.UsageDays.replace('{count}', String(days));
    const period = dialog.getByRole('button', { name: label, exact: true });

    await period.click();
    await expect(period).toHaveAttribute('aria-pressed', 'true');
    await expect(empty).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: copy.UsageRefresh, exact: true })
    ).toBeEnabled();
    await expectScreenshot(`usage-period-${days}`, {
      ready: () => expect(period).toHaveAttribute('aria-pressed', 'true')
    });
  }

  await dialog.getByRole('button', { name: copy.UsageRefresh, exact: true }).click();
  await expect(dialog.getByRole('button', { name: copy.UsageRefresh, exact: true })).toBeEnabled();
  await expect(empty).toBeVisible();
  await expect(dialog.getByRole('table')).toBeVisible();
  await expect(dialog.getByRole('img', { name: copy.UsageDaily, exact: true })).toBeVisible();

  for (const label of [copy.UsageAgents, copy.UsageByDay, copy.UsageModels]) {
    await dialog.getByRole('button', { name: label, exact: true }).click();
    await expect(empty).toBeVisible();
    await expect(dialog.getByRole('columnheader', { name: label, exact: true })).toBeVisible();
  }

  await expectAccessibility('usage-empty-filtered');
});

test('Analytics settings explain that diagnostic controls require the desktop', async ({
  page,
  expectScreenshot,
  setDevice,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.AnalyticsTitle, exact: true })
    .click();
  await expect(dialog.getByText(copy.AnalyticsDesktop, { exact: true })).toBeVisible();
  await expect(
    dialog.getByRole('searchbox', { name: copy.AnalyticsSearch, exact: true })
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('combobox', { name: copy.AnalyticsLevel, exact: true })
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: copy.AnalyticsRefresh, exact: true })
  ).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: copy.AnalyticsExport, exact: true })).toHaveCount(
    0
  );
  await expectScreenshot('analytics-unavailable', {
    ready: () => expect(dialog.getByText(copy.AnalyticsDesktop, { exact: true })).toBeVisible()
  });
  await expectAccessibility('analytics-browser-unavailable');

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.GeneralSettingsTitle, exact: true })
    .click();
  await dialog.getByRole('combobox', { name: copy.GeneralSettingsLanguage }).click();
  await page.getByRole('option', { name: copy.ItalianOwnName, exact: true }).click();
  const italian = catalogs.italian;
  const localized = page.getByRole('dialog', { name: italian.Settings });

  await setDevice('tablet');
  const analyticsNavigation = localized
    .getByRole('navigation')
    .getByRole('button', { name: italian.AnalyticsTitle, exact: true });

  await analyticsNavigation.click();
  await localized
    .getByRole('heading', { level: 2, name: italian.AnalyticsTitle, exact: true })
    .hover();
  await expectScreenshot('analytics-unavailable', {
    ready: () =>
      expect(localized.getByText(italian.AnalyticsDesktop, { exact: true })).toBeVisible()
  });
  await expectAccessibility('analytics-browser-unavailable-italian-narrow');
});

test('Updates settings explain browser limitations without offering native actions', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.Updates, exact: true })
    .click();
  await expect(dialog.getByText(copy.UpdateUnavailable, { exact: true })).toBeVisible();
  await expect(dialog.getByRole('button', { name: copy.UpdateCheck, exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: copy.UpdateInstall, exact: true })).toHaveCount(
    0
  );
  await expectScreenshot('updates-browser-unavailable', {
    ready: () => expect(dialog.getByText(copy.UpdateUnavailable, { exact: true })).toBeVisible()
  });
  await expectAccessibility('updates-browser-unavailable');
});

test('Integrations settings preview, cancel and import a real vault with warnings', async ({
  page,
  rpc,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.IntegrationsTitle, exact: true })
    .click();

  await expectScreenshot('integrations-empty-history', {
    ready: () =>
      expect(dialog.getByText(copy.IntegrationHistoryEmpty, { exact: true })).toBeVisible()
  });
  await expectAccessibility('integrations-catalogue');

  const vaultPath = Bun.fileURLToPath(new URL('../fixtures/settings-vault', import.meta.url));
  const name = dialog.getByRole('textbox', { name: copy.IntegrationName, exact: true });
  const switches = dialog.getByRole('switch');
  const status = (label: string) => dialog.getByRole('heading', { name: label, exact: true });
  const back = dialog.getByRole('button', { name: copy.IntegrationsTitle, exact: true }).last();
  const openObsidian = async () => {
    await dialog.getByRole('button', { name: copy.IntegrationObsidian, exact: true }).click();
    await expect(
      dialog.getByRole('heading', { name: copy.IntegrationObsidian, exact: true })
    ).toBeFocused();
  };
  const chooseVault = async () => {
    const picker = page.waitForEvent('filechooser');

    await dialog.getByRole('button', { name: copy.IntegrationChooseFolder }).click();
    await (await picker).setFiles(vaultPath);
    await expect(switches).toHaveCount(2);
  };
  const start = (notes: string) =>
    dialog.getByRole('button', {
      name: copy.IntegrationStart.replace('{notes}', notes),
      exact: true
    });

  await openObsidian();
  await name.fill('x'.repeat(201));
  await expect(name).toHaveValue('x'.repeat(200));
  await expectScreenshot('vault-name-limit', {
    ready: () => expect(name).toHaveValue('x'.repeat(200))
  });
  await name.fill('Cancelled settings vault');
  // The test clock is fixed. Give the first import its own history timestamp.
  await rpc.ago(1, chooseVault);
  await expect(switches.nth(0)).toBeChecked();
  await expect(switches.nth(1)).toBeChecked();
  const destination = dialog.getByRole('combobox', {
    name: copy.IntegrationDestination,
    exact: true
  });

  await expect(destination).toHaveText(copy.IntegrationNoProject);
  await destination.click();
  await page.getByRole('option', { name: copy.IntegrationNoProject, exact: true }).click();
  const skipped = dialog.locator('summary', { hasText: copy.IntegrationEmptyNote });
  const missing = dialog.locator('summary', { hasText: copy.IntegrationMissingLink });

  await skipped.click();
  await missing.click();
  await expect(dialog.getByText('empty.md', { exact: true })).toBeVisible();
  await expect(dialog.getByText('first.md → missing-note', { exact: true })).toBeVisible();
  await expectScreenshot('vault-preview-warnings', {
    ready: () => expect(switches).toHaveCount(2)
  });
  await skipped.click();
  await missing.click();
  await switches.nth(0).click();
  await switches.nth(1).click();
  await expect(start('0 notes')).toBeDisabled();
  await expectScreenshot('vault-no-notes-selected', {
    ready: () => expect(start('0 notes')).toBeDisabled()
  });
  await dialog.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(status(copy.IntegrationCancelled)).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: copy.IntegrationResume, exact: true })
  ).toHaveCount(0);
  await expectScreenshot('vault-preview-cancelled', {
    ready: () => expect(status(copy.IntegrationCancelled)).toBeVisible()
  });
  await back.click();
  await openObsidian();
  await name.fill('Imported settings vault');
  await chooseVault();
  await switches.nth(1).click();
  await expect(start('1 note')).toBeEnabled();
  await expectScreenshot('vault-one-note-selected', {
    ready: () => expect(start('1 note')).toBeEnabled()
  });
  await start('1 note').click();
  const openNote = dialog.getByRole('link', { name: copy.IntegrationOpenNote, exact: true });

  await expect(status(copy.IntegrationCompleted)).toBeVisible();
  await expect(openNote).toHaveCount(1);
  await expectScreenshot('vault-import-completed', {
    ready: () => expect(openNote).toBeVisible()
  });
  await expectAccessibility('integrations-completed');
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.IntegrationsTitle, exact: true })
    .click();
  await dialog.getByRole('button', { name: 'Imported settings vault' }).click();
  await expect(openNote).toHaveCount(1);
  await expectScreenshot('vault-history-reopened', {
    ready: () => expect(status(copy.IntegrationCompleted)).toBeVisible()
  });
  await openNote.click();
  await expect(page).toHaveURL(/\/notes\/[^/]+$/);
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('textbox', { name: copy.NotePageEditor, exact: true })).toContainText(
    'A note imported from the settings journey.'
  );
});

test('Integrations import the single file that Notion and Evernote export', async ({
  page,
  expectScreenshot,
  expect
}) => {
  await page.goto('/notes');
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const choose = async (app: string, extension: string, fixture: string) => {
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await dialog
      .getByRole('navigation')
      .getByRole('button', { name: copy.IntegrationsTitle, exact: true })
      .click();
    await dialog.getByRole('button', { name: app, exact: true }).click();
    const picker = page.waitForEvent('filechooser');

    await dialog
      .getByRole('button', { name: copy.IntegrationChooseFile.replace('{extension}', extension) })
      .click();
    await (
      await picker
    ).setFiles(Bun.fileURLToPath(new URL(`../fixtures/${fixture}`, import.meta.url)));
  };
  const importAndOpen = async (text: string) => {
    await dialog
      .getByRole('button', {
        name: copy.IntegrationStart.replace('{notes}', '1 note'),
        exact: true
      })
      .click();
    await dialog.getByRole('link', { name: copy.IntegrationOpenNote, exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByRole('textbox', { name: copy.NotePageEditor, exact: true })
    ).toContainText(text);
  };

  await choose(copy.IntegrationNotion, '.zip', 'notion-export.zip');
  await expectScreenshot('notion-file-preview', {
    ready: () => expect(dialog.getByRole('switch', { name: 'Cells' })).toBeChecked()
  });
  await importAndOpen('The unit of life.');
  await choose(copy.IntegrationEvernote, '.enex', 'evernote-export.enex');
  await expect(dialog.getByRole('switch', { name: 'DNA' })).toBeChecked();
  await importAndOpen('Carries genetic information.');
});

const reviewTheme = {
  version: 1,
  id: 'settings-review',
  name: 'Settings review',
  colors: {},
  light: {},
  dark: {}
};

test(
  'Appearance settings capture schemes sliders and the custom theme lifecycle',
  { tag: '@long' },
  async ({ page, expectScreenshot, expectAccessibility, expect }) => {
    await page.goto('/notes');
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: copy.Settings });
    const navigation = dialog.getByRole('navigation');

    await expect(dialog.getByRole('slider', { name: copy.TextSize, exact: true })).toBeEnabled();
    await expectScreenshot('appearance-initial', {
      // Journeys follow the emulated system theme.
      ready: () =>
        expect(
          dialog.getByRole('radio', { name: copy.SystemAppearance, exact: true })
        ).toBeChecked()
    });

    for (const [index, mode] of [copy.Light, copy.SystemAppearance, copy.Dark].entries()) {
      const choice = dialog.getByRole('radio', { name: mode, exact: true });

      await choice.click();
      await expect(choice).toBeChecked();
      await expect(choice).toBeEnabled();
      await expectScreenshot(`scheme-${index}`, {
        ready: () => expect(choice).toBeChecked()
      });
    }

    for (const [index, label] of [
      copy.AppearanceContrast,
      copy.GlassOpacity,
      copy.PanelAnimations
    ].entries()) {
      const slider = dialog.getByRole('slider', { name: label, exact: true });
      const original = await slider.inputValue();

      // Centering scrolls controls under the pointer and Chromium updates hover asynchronously,
      // so park it on the navigation, which does not scroll.
      await navigation.hover({ position: { x: 1, y: 1 } });
      await slider.press('End');
      await expect(slider).toBeEnabled();
      await expectScreenshot(`slider-${index}-maximum`, {
        center: slider,
        ready: () => expect(slider).toHaveValue(index === 0 ? '150' : index === 1 ? '100' : '400')
      });
      await slider.press('Home');
      await expect(slider).toBeEnabled();
      await expectScreenshot(`slider-${index}-minimum`, {
        center: slider,
        ready: () => expect(slider).toHaveValue(index === 0 ? '75' : index === 1 ? '40' : '0')
      });
      await dialog
        .getByRole('button', { name: `${copy.ResetSetting}: ${label}`, exact: true })
        .click();
      await navigation.hover({ position: { x: 1, y: 1 } });
      await expect(slider).toHaveValue(original);
      await expect(slider).toBeEnabled();
      await expectScreenshot(`slider-${index}-reset`, {
        center: slider,
        ready: () => expect(slider).toHaveValue(original)
      });
    }

    const zoom = dialog.getByRole('slider', { name: copy.TextSize, exact: true });

    for (const [key, value] of [
      ['End', 200],
      ['Home', 50]
    ] as const) {
      await zoom.press(key);
      await expect(zoom).toHaveValue(String(value));
      await expect(zoom).toBeEnabled();
      await expectScreenshot(`zoom-boundary-${value}`, {
        center: zoom,
        scrollToEnd: value === 200 ? dialog.locator('.settings-scroll') : undefined,
        ready: async () => {
          await expect(zoom).toHaveValue(String(value));
          const bounds = await dialog.boundingBox();
          const viewport = page.viewportSize()!;

          expect(bounds).not.toBeNull();
          expect(bounds!.y).toBeGreaterThanOrEqual(0);
          expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
        }
      });
    }

    await dialog
      .getByRole('button', { name: `${copy.ResetSetting}: ${copy.TextSize}`, exact: true })
      .click();
    await expect(zoom).toHaveValue('100');
    await expect(zoom).toBeEnabled();
    await expectScreenshot('zoom-reset', {
      center: zoom,
      ready: () => expect(zoom).toHaveValue('100')
    });

    for (let value = 105; value <= 130; value += 5) {
      await zoom.press('ArrowRight');
      await expect(zoom).toHaveValue(String(value));
      await expect(zoom).toBeEnabled();
    }

    await expect(zoom).toHaveValue('130');
    await expect(zoom).toBeEnabled();
    await expectScreenshot('zoom-changed', {
      center: zoom,
      ready: () => expect(zoom).toHaveValue('130')
    });
    await zoom.press('ArrowLeft');
    await expect(zoom).toHaveValue('125');
    await expect(zoom).toBeEnabled();
    await navigation.getByRole('button', { name: copy.GeneralSettingsTitle, exact: true }).click();
    await navigation.getByRole('button', { name: copy.Appearance, exact: true }).click();

    const themes = dialog.locator('.settings-theme-select');

    await expect(themes).toHaveCount(9);
    const names = await themes.allTextContents();

    for (const [index, raw] of names.entries()) {
      const name = raw.trim();
      const theme = dialog.getByRole('button', { name, exact: true });

      await theme.click();
      await expect(theme).toHaveAttribute('aria-pressed', 'true');
      await expect(theme).toBeEnabled();
      await expectScreenshot(`theme-${index}`, {
        ready: () => expect(theme).toHaveAttribute('aria-pressed', 'true')
      });
    }

    // Return to the canonical palette before capturing editors and validation.
    await dialog.getByRole('button', { name: names[0]!.trim(), exact: true }).click();
    await expect(dialog.getByRole('button', { name: names[0]!.trim(), exact: true })).toBeEnabled();
    await dialog.getByRole('button', { name: copy.AddTheme, exact: true }).click();
    const importer = page.getByRole('dialog', { name: copy.AddTheme, exact: true });
    const json = importer.getByRole('textbox', { name: copy.ThemeJson });
    const save = importer.getByRole('button', { name: copy.Save, exact: true });

    await expect(save).toBeDisabled();
    await expectScreenshot('theme-import-empty', {
      ready: () => expect(save).toBeDisabled()
    });

    for (const [index, value] of [
      '{invalid json',
      JSON.stringify({ ...reviewTheme, version: 2 }),
      JSON.stringify({ ...reviewTheme, name: '' }),
      JSON.stringify({ ...reviewTheme, colors: { foreground: 'not-a-color' } })
    ].entries()) {
      await json.fill(value);
      await save.click();
      await expect(importer.getByRole('alert')).toHaveText(copy.ThemeImportFailed);
      await expect(json).toHaveAttribute('aria-invalid', 'true');
      await expectScreenshot(`theme-import-invalid-${index}`, {
        ready: () => expect(importer.getByRole('alert')).toHaveText(copy.ThemeImportFailed)
      });
    }

    await importer.getByLabel(copy.ChooseThemeFile, { exact: true }).setInputFiles({
      name: 'oversize.json',
      mimeType: 'application/json',
      buffer: Buffer.from(' '.repeat(65537))
    });
    await expect(importer.getByRole('alert')).toHaveText(copy.ThemeImportFailed);
    await expectScreenshot('theme-file-too-large', {
      ready: () => expect(importer.getByRole('alert')).toBeVisible()
    });
    const importedTheme = { ...reviewTheme, id: 'settings-imported', name: 'Settings imported' };

    await importer.getByLabel(copy.ChooseThemeFile, { exact: true }).setInputFiles({
      name: 'settings-theme.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(importedTheme))
    });
    await expect(json).toHaveValue(JSON.stringify(importedTheme));
    await expect(importer.getByRole('alert')).toHaveCount(0);
    await expectScreenshot('theme-file-valid', {
      ready: () => expect(json).toHaveValue(JSON.stringify(importedTheme))
    });
    await save.click();
    await expect(importer).toBeHidden();
    await expect(
      dialog.getByRole('button', { name: importedTheme.name, exact: true })
    ).toBeVisible();
    const savedNotice = page.locator('.ui-toast').filter({ hasText: copy.Saved });

    await expect(savedNotice).toBeVisible();
    await savedNotice.hover();
    await expectScreenshot('theme-save-notification', {
      ready: () => expect(savedNotice).toBeVisible()
    });
    await savedNotice.getByRole('button', { name: copy.Close, exact: true }).click();
    await expect(savedNotice).toBeHidden();
    await expectScreenshot('theme-file-imported', {
      ready: () =>
        expect(dialog.getByRole('button', { name: importedTheme.name, exact: true })).toBeVisible()
    });
    await dialog.getByRole('button', { name: copy.CreateTheme, exact: true }).click();
    const creator = page.getByRole('dialog', { name: copy.CreateTheme, exact: true });

    await creator
      .getByRole('textbox', { name: copy.ThemeJson })
      .fill(JSON.stringify(reviewTheme, null, 2));
    await expectScreenshot('theme-create-draft', {
      ready: () =>
        expect(creator.getByRole('textbox', { name: copy.ThemeJson })).toHaveValue(
          JSON.stringify(reviewTheme, null, 2)
        )
    });
    await creator.getByRole('button', { name: copy.Save, exact: true }).click();
    await expect(creator).toBeHidden();
    await dismissNotice({ expect }, page, copy.Saved);
    const custom = dialog.getByRole('button', { name: reviewTheme.name, exact: true });

    await expect(custom).toBeVisible();
    await custom.click();
    await expect(custom).toHaveAttribute('aria-pressed', 'true');
    await expect(custom).toBeEnabled();
    await expectScreenshot('theme-created-selected', {
      center: custom,
      ready: () => expect(custom).toHaveAttribute('aria-pressed', 'true')
    });
    await dialog
      .getByRole('button', { name: `${copy.EditTheme}: ${reviewTheme.name}`, exact: true })
      .click();
    const editor = page.getByRole('dialog', { name: copy.EditTheme, exact: true });
    const edited = { ...reviewTheme, name: 'Settings review edited' };

    await editor
      .getByRole('textbox', { name: copy.ThemeJson })
      .fill(JSON.stringify(edited, null, 2));
    await expectScreenshot('theme-edit-draft', {
      ready: () =>
        expect(editor.getByRole('button', { name: copy.Save, exact: true })).toBeEnabled()
    });
    await editor.getByRole('button', { name: copy.Save, exact: true }).click();
    await expect(editor).toBeHidden();
    await dismissNotice({ expect }, page, copy.Saved);
    const downloadEvent = page.waitForEvent('download');

    await dialog
      .getByRole('button', { name: `${copy.ExportTheme}: ${edited.name}`, exact: true })
      .click();
    const download = await downloadEvent;

    expect(download.suggestedFilename()).toBe(`${reviewTheme.id}.json`);
    expect(JSON.parse(await Bun.file((await download.path())!).text())).toMatchObject(edited);
    await dialog
      .getByRole('button', { name: `${copy.DuplicateTheme}: ${edited.name}`, exact: true })
      .click();
    await creator
      .getByRole('textbox', { name: copy.ThemeJson })
      .fill(
        JSON.stringify({ ...reviewTheme, id: 'settings-copy', name: 'Settings copy' }, null, 2)
      );
    await expectScreenshot('theme-duplicate-draft', {
      ready: () => expect(creator).toBeVisible()
    });
    await creator.getByRole('button', { name: copy.Cancel, exact: true }).click();
    await expect(creator).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Settings copy', exact: true })).toHaveCount(0);
    await dialog
      .getByRole('button', { name: `${copy.DuplicateTheme}: ${edited.name}`, exact: true })
      .click();
    const duplicate = { ...reviewTheme, id: 'settings-copy', name: 'Settings copy' };

    await creator
      .getByRole('textbox', { name: copy.ThemeJson })
      .fill(JSON.stringify(duplicate, null, 2));
    await creator.getByRole('button', { name: copy.Save, exact: true }).click();
    await expect(creator).toBeHidden();
    await dismissNotice({ expect }, page, copy.Saved);
    await expectScreenshot('theme-duplicate-saved', {
      ready: () =>
        expect(dialog.getByRole('button', { name: duplicate.name, exact: true })).toBeVisible()
    });
    await dialog
      .getByRole('button', { name: `${copy.DeleteTheme}: ${edited.name}`, exact: true })
      .click();
    const removal = page.getByRole('alertdialog', { name: copy.DeleteTheme, exact: true });
    const confirm = removal.getByRole('button', { name: copy.DeleteTheme, exact: true });

    await expect(confirm).toBeDisabled();
    await removal.getByRole('textbox').fill('wrong confirmation');
    await expect(confirm).toBeDisabled();
    await expectScreenshot('theme-delete-wrong-confirmation', {
      ready: () => expect(confirm).toBeDisabled()
    });
    await removal.getByRole('button', { name: copy.Cancel, exact: true }).click();
    await expect(removal).toBeHidden();
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await expect(dialog.getByRole('button', { name: edited.name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await dialog
      .getByRole('button', { name: `${copy.DeleteTheme}: ${edited.name}`, exact: true })
      .click();
    await expect(removal.getByRole('textbox')).toHaveValue('');
    await removal.getByRole('textbox').fill(copy.DeleteConfirmationWord);
    await expect(confirm).toBeEnabled();
    await expectScreenshot('theme-delete-confirmed', {
      ready: () => expect(confirm).toBeEnabled()
    });
    await confirm.click();
    await expect(removal).toBeHidden();
    await dismissNotice({ expect }, page, copy.ThemeDeleted);
    await expect(dialog.getByRole('button', { name: edited.name, exact: true })).toHaveCount(0);
    await expectScreenshot('theme-deleted', {
      ready: () =>
        expect(dialog.getByRole('button', { name: edited.name, exact: true })).toHaveCount(0)
    });
    await expectAccessibility('appearance-after-theme-removal');
  }
);

test('Project settings validate names edit identities and guard deletion', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation');

  await navigation.getByRole('button', { name: copy.ProjectSettingsTitle, exact: true }).click();
  await expect(dialog.getByText(copy.NoProjectsYet, { exact: true })).toBeVisible();
  await expectScreenshot('projects-empty', {
    ready: () => expect(dialog.getByText(copy.NoProjectsYet, { exact: true })).toBeVisible()
  });
  await dialog.getByRole('button', { name: copy.Close, exact: true }).click();
  await page.getByRole('combobox', { name: copy.ChooseProject }).click();
  await page
    .locator('[data-slot="combobox-popup"]')
    .getByRole('button', { name: copy.NewProject, exact: true })
    .click();
  const create = page.getByRole('dialog', { name: copy.NewProject, exact: true });

  await create
    .getByRole('textbox', { name: copy.ProjectName, exact: true })
    .fill('Settings subject');
  await expectScreenshot('project-create', {
    ready: () =>
      expect(create.getByRole('button', { name: copy.CreateProject, exact: true })).toBeEnabled()
  });
  await create.getByRole('button', { name: copy.CreateProject, exact: true }).click();
  await expect(create).toBeHidden();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.ProjectSettingsTitle, exact: true }).click();
  await expectScreenshot('projects-index', {
    ready: () =>
      expect(dialog.getByRole('button', { name: 'Settings subject', exact: true })).toBeVisible()
  });
  await dialog.getByRole('button', { name: 'Settings subject', exact: true }).click();
  const name = dialog.getByRole('textbox', { name: copy.ProjectName, exact: true });
  const save = name
    .locator('xpath=ancestor::form')
    .getByRole('button', { name: copy.Save, exact: true });

  await expect(save).toBeDisabled();
  await expectScreenshot('project-details', {
    ready: () => expect(name).toHaveValue('Settings subject')
  });

  for (const [index, value] of ['', '   '].entries()) {
    await name.fill(value);
    await expect(save).toBeDisabled();
    await expectScreenshot(`project-invalid-name-${index}`, {
      ready: () => expect(save).toBeDisabled()
    });
  }

  await name.fill('S'.repeat(201));
  await expect(name).toHaveValue('S'.repeat(200));
  await expect(save).toBeDisabled();
  await expectScreenshot('project-name-length-limit', {
    ready: () => expect(name).toHaveValue('S'.repeat(200))
  });
  await name.fill('S'.repeat(101));
  await expect(save).toBeDisabled();
  await expectScreenshot('project-name-domain-limit', {
    ready: () => expect(save).toBeDisabled()
  });
  await name.fill('S'.repeat(100));
  await expect(save).toBeEnabled();
  await name.press('Enter');
  await expect(dialog.getByRole('heading', { name: 'S'.repeat(100), exact: true })).toBeVisible();
  await dismissNotice({ expect }, page, copy.ProjectSettingsSaved);
  await expect(save).toBeDisabled();
  // Refocusing restores the caret without scrolling; move it so Home scrolls the field back.
  await name.press('End');
  await name.press('Home');
  await expect(name).toHaveJSProperty('selectionStart', 0);
  await expectScreenshot('project-name-maximum-saved', {
    ready: async () => {
      await expect(name).toHaveValue('S'.repeat(100));
      await expect(name).toHaveJSProperty('scrollLeft', 0);
    }
  });
  await name.fill('Renamed settings subject');
  await name.press('Enter');
  await expect(save).toBeDisabled();
  await expect(
    dialog.getByRole('heading', { name: 'Renamed settings subject', exact: true })
  ).toBeVisible();
  await dismissNotice({ expect }, page, copy.ProjectSettingsSaved);
  await expectScreenshot('project-renamed', {
    ready: () => expect(name).toHaveValue('Renamed settings subject')
  });
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
  const icon = page.getByRole('dialog', { name: copy.SubjectIconTitle, exact: true });

  await expectScreenshot('project-icon-automatic', {
    ready: () =>
      expect(
        icon.getByRole('button', { name: copy.SubjectIconAutomatic, exact: true })
      ).toHaveAttribute('aria-pressed', 'true')
  });
  await icon.getByRole('button', { name: copy.SubjectIconCustom, exact: true }).click();
  const letters = icon.getByRole('textbox', { name: copy.SubjectIconLetters, exact: true });
  const saveIcon = icon.getByRole('button', { name: copy.Save, exact: true });

  for (const [index, value] of ['', 'A B', 'ABCD'].entries()) {
    await letters.fill(value);
    await expect(saveIcon).toBeDisabled();
    await expectScreenshot(`project-monogram-invalid-${index}`, {
      ready: () => expect(saveIcon).toBeDisabled()
    });
  }

  await letters.fill('èc');
  await expect(letters).toHaveValue('ÈC');
  await expect(saveIcon).toBeEnabled();
  await expectScreenshot('project-monogram-valid', {
    ready: () => expect(letters).toHaveValue('ÈC')
  });
  await icon.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(icon).toBeHidden();
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
  await expect(
    icon.getByRole('button', { name: copy.SubjectIconAutomatic, exact: true })
  ).toHaveAttribute('aria-pressed', 'true');
  await icon.getByRole('button', { name: copy.SubjectIconCustom, exact: true }).click();
  await letters.fill('èc');
  await saveIcon.click();
  await expect(icon).toBeHidden();
  await dismissNotice({ expect }, page, copy.SubjectIconSaved);
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
  await expect(letters).toHaveValue('ÈC');
  await expectScreenshot('project-monogram-reopened', {
    ready: () => expect(letters).toHaveValue('ÈC')
  });
  await icon.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(icon).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await navigation.getByRole('button', { name: copy.ProjectSettingsTitle, exact: true }).click();
  await dialog.getByRole('button', { name: 'Renamed settings subject', exact: true }).click();
  await expect(name).toHaveValue('Renamed settings subject');
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
  await expect(letters).toHaveValue('ÈC');
  await icon.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(icon).toBeHidden();
  await dialog.getByRole('button', { name: copy.ProjectSettingsDelete, exact: true }).click();
  const removal = page.getByRole('alertdialog', {
    name: copy.ProjectSettingsDelete,
    exact: true
  });
  const confirm = removal.getByRole('button', { name: copy.ProjectSettingsDelete, exact: true });

  await expect(confirm).toBeDisabled();
  await removal.getByRole('textbox').fill('wrong subject');
  await expect(confirm).toBeDisabled();
  await expectScreenshot('project-delete-wrong-name', {
    ready: () => expect(confirm).toBeDisabled()
  });
  await removal.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(removal).toBeHidden();
  await expect(name).toHaveValue('Renamed settings subject');
  await dialog.getByRole('button', { name: copy.ProjectSettingsDelete, exact: true }).click();
  await expect(removal.getByRole('textbox')).toHaveValue('');
  await removal.getByRole('textbox').fill('Renamed settings subject');
  await expect(confirm).toBeEnabled();
  await expectScreenshot('project-delete-confirmed', {
    ready: () => expect(confirm).toBeEnabled()
  });
  await confirm.click();
  await expect(removal).toBeHidden();
  await expect(dialog.getByText(copy.NoProjectsYet, { exact: true })).toBeVisible();
  await expectScreenshot('projects-deleted', {
    ready: () => expect(dialog.getByText(copy.NoProjectsYet, { exact: true })).toBeVisible()
  });
  await expectAccessibility('projects-after-delete');
});

async function openProjectIconSettings({ expect }: Pick<BrowserFixtures, 'expect'>, page: Page) {
  await page.goto('/notes');
  await page.getByRole('combobox', { name: copy.ChooseProject }).click();
  await page
    .locator('[data-slot="combobox-popup"]')
    .getByRole('button', { name: copy.NewProject, exact: true })
    .click();
  const create = page.getByRole('dialog', { name: copy.NewProject, exact: true });

  await create
    .getByRole('textbox', { name: copy.ProjectName, exact: true })
    .fill('Renamed settings subject');
  await create.getByRole('button', { name: copy.CreateProject, exact: true }).click();
  await expect(create).toBeHidden();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const navigation = dialog.getByRole('navigation');

  await navigation.getByRole('button', { name: copy.ProjectSettingsTitle, exact: true }).click();
  await dialog.getByRole('button', { name: 'Renamed settings subject', exact: true }).click();
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
  const icon = page.getByRole('dialog', { name: copy.SubjectIconTitle, exact: true });

  await icon.getByRole('button', { name: copy.SubjectIconCustom, exact: true }).click();
  await icon.getByRole('textbox', { name: copy.SubjectIconLetters, exact: true }).fill('èc');
  const saveIcon = icon.getByRole('button', { name: copy.Save, exact: true });

  await saveIcon.click();
  await expect(icon).toBeHidden();
  await dismissNotice({ expect }, page, copy.SubjectIconSaved);
  await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();

  return { dialog, navigation, icon, saveIcon };
}

async function captureProjectIconChoices(
  { expect }: Pick<BrowserFixtures, 'expect'>,
  group: Locator,
  prefix: string,
  expectScreenshot: ExpectScreenshot
) {
  const choices = group.getByRole('radio');

  await expect(group).toBeVisible();
  const count = await choices.count();

  expect(count).toBeGreaterThan(1);

  for (let index = 0; index < count; index++) {
    await choices.nth(index).click();
    await expectScreenshot(`${prefix}-${index}`, {
      ready: () => expect(choices.nth(index)).toBeChecked()
    });
  }

  await choices.nth(1).click();
}

test(
  'Project settings search select and persist every symbol',
  { tag: '@long' },
  async ({ page, expectScreenshot, expect }) => {
    const { dialog, icon, saveIcon } = await openProjectIconSettings({ expect }, page);

    await icon.getByRole('button', { name: copy.SubjectIconSymbols, exact: true }).click();
    const symbolSearch = icon.getByRole('searchbox', { name: copy.SubjectIconSearch, exact: true });

    await symbolSearch.fill('no-symbol-928');
    await expect(icon.getByText(copy.SearchNoResults, { exact: true })).toBeVisible();
    await expectScreenshot('project-symbol-search-empty', {
      ready: () => expect(icon.getByText(copy.SearchNoResults, { exact: true })).toBeVisible()
    });
    await symbolSearch.fill('');
    const symbols = icon.getByRole('radiogroup', { name: copy.SubjectIconSymbols, exact: true });

    await captureProjectIconChoices({ expect }, symbols, 'project-symbol', expectScreenshot);
    await expectScreenshot('project-symbol-selected', {
      ready: () => expect(symbols.getByRole('radio').nth(1)).toBeChecked()
    });
    await saveIcon.click();
    await expect(icon).toBeHidden();
    await dismissNotice({ expect }, page, copy.SubjectIconSaved);
    await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
    await expect(symbols.getByRole('radio').nth(1)).toBeChecked();
    await expectScreenshot('project-symbol-reopened', {
      ready: () => expect(symbols.getByRole('radio').nth(1)).toBeChecked()
    });
  }
);

test(
  'Project settings select every emoji and color and persist the identity',
  { tag: '@long' },
  async ({ page, expectScreenshot, expect }) => {
    const { dialog, navigation, icon, saveIcon } = await openProjectIconSettings({ expect }, page);

    await icon.getByRole('button', { name: copy.SubjectIconEmojis, exact: true }).click();
    const emojis = icon.getByRole('radiogroup', { name: copy.SubjectIconEmojis, exact: true });

    await captureProjectIconChoices({ expect }, emojis, 'project-emoji', expectScreenshot);
    await expectScreenshot('project-emoji-selected', {
      ready: () => expect(emojis.getByRole('radio').nth(1)).toBeChecked()
    });
    const colors = icon.getByRole('radiogroup', { name: copy.SubjectIconColor, exact: true });

    await captureProjectIconChoices({ expect }, colors, 'project-color', expectScreenshot);
    await expectScreenshot('project-color-selected', {
      ready: () => expect(colors.getByRole('radio').nth(1)).toBeChecked()
    });
    await saveIcon.click();
    await expect(icon).toBeHidden();
    await dismissNotice({ expect }, page, copy.SubjectIconSaved);
    await expectScreenshot('project-identity-saved', {
      ready: () =>
        expect(
          dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true })
        ).toBeEnabled()
    });
    await page.reload();
    await page.getByRole('button', { name: copy.Settings, exact: true }).click();
    await navigation.getByRole('button', { name: copy.ProjectSettingsTitle, exact: true }).click();
    await dialog.getByRole('button', { name: 'Renamed settings subject', exact: true }).click();
    await expect(dialog.getByRole('textbox', { name: copy.ProjectName, exact: true })).toHaveValue(
      'Renamed settings subject'
    );
    await dialog.getByRole('button', { name: copy.SubjectIconChange, exact: true }).click();
    await expect(emojis.getByRole('radio').nth(1)).toBeChecked();
    await expect(colors.getByRole('radio').nth(1)).toBeChecked();
    await expectScreenshot('project-identity-reopened', {
      ready: () => expect(emojis.getByRole('radio').nth(1)).toBeChecked()
    });
    await icon.getByRole('button', { name: copy.Cancel, exact: true }).click();
    await expect(icon).toBeHidden();
  }
);

test('Data settings recover invalid imports and guard backup deletion and restore', async ({
  page,
  expectScreenshot,
  expectAccessibility,
  expect
}) => {
  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  const dialog = page.getByRole('dialog', { name: copy.Settings });

  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.DataSettingsTitle, exact: true })
    .click();
  const create = dialog.getByRole('button', { name: copy.DataCreate, exact: true });

  await expect(create).toBeEnabled();
  await expect(dialog.getByText(copy.DataEmptyTitle, { exact: true })).toBeVisible();
  await expectScreenshot('data-empty', {
    ready: () => expect(create).toBeEnabled()
  });

  for (const [index, buffer] of [
    Buffer.from(''),
    Buffer.from('This is not a Study backup.'),
    Buffer.from('STUDYBK1\ncorrupt-archive')
  ].entries()) {
    await dialog
      .locator('input[type="file"]')
      .and(dialog.getByLabel(copy.DataImport, { exact: true }))
      .setInputFiles({
        name: 'invalid.studybackup',
        mimeType: 'application/octet-stream',
        buffer
      });
    await expect(
      dialog.getByText(index < 2 ? copy.DataFileError : copy.DataUncertain, { exact: true })
    ).toBeVisible();
    // A rejected file changed nothing, so only an unconfirmed import holds back other work.
    const settled = () =>
      index < 2 ? expect(create).toBeEnabled() : expect(create).toBeDisabled();

    await settled();
    await expectScreenshot(`data-invalid-import-${index}`, { ready: settled });

    if (index === 2) {
      await dialog.getByRole('button', { name: copy.DataRefresh, exact: true }).click();
      const acknowledge = dialog.getByRole('button', { name: copy.DataAcknowledge, exact: true });

      await expect(acknowledge).toBeEnabled();
      await expect(create).toBeDisabled();
      await expectScreenshot('data-uncertain-after-refresh', {
        ready: () => expect(acknowledge).toBeEnabled()
      });
      await acknowledge.click();
    }

    await expect(create).toBeEnabled();
    await expect(dialog.getByText(copy.DataEmptyTitle, { exact: true })).toBeVisible();
  }

  await create.click();
  const preview = dialog.getByRole('button', { name: copy.DataPreview, exact: true });
  const downloadButton = dialog.getByRole('button', { name: copy.DataDownload, exact: true });

  await expect(preview).toHaveCount(1);
  await expect(preview).toBeEnabled();
  await dismissNotice({ expect }, page, copy.DataBackupCreated);
  await expectScreenshot('data-created', {
    ready: () => expect(preview).toBeEnabled()
  });
  await expectAccessibility('saved-backup');
  const downloadEvent = page.waitForEvent('download');

  await downloadButton.click();
  const download = await downloadEvent;

  expect(download.suggestedFilename()).toMatch(/\.studybackup$/);
  const backup = await Bun.file((await download.path())!).bytes();

  expect(new TextDecoder().decode(backup.slice(0, 9))).toBe('STUDYBK1\n');
  await expect(downloadButton).toBeEnabled();
  await preview.click();
  const restore = page.getByRole('alertdialog', { name: copy.DataPreview, exact: true });
  const accept = restore.getByRole('button', { name: copy.DataAccept, exact: true });

  await expect(accept).toBeDisabled();
  await expectScreenshot('data-restore-preview', {
    ready: () => expect(restore.getByRole('table')).toBeVisible()
  });
  await restore.getByRole('textbox').fill('wrong confirmation');
  await expect(accept).toBeDisabled();
  await expectScreenshot('data-restore-wrong-confirmation', {
    ready: () => expect(accept).toBeDisabled()
  });
  await restore.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(restore).toBeHidden();
  const remove = dialog.getByRole('button', { name: copy.DataDelete, exact: true });

  await remove.click();
  const deletion = page.getByRole('alertdialog', { name: copy.DataDelete, exact: true });
  const confirmDelete = deletion.getByRole('button', { name: copy.DataDelete, exact: true });

  await expect(confirmDelete).toBeDisabled();
  await deletion.getByRole('textbox').fill('wrong');
  await expect(confirmDelete).toBeDisabled();
  await expectScreenshot('data-delete-wrong-confirmation', {
    ready: () => expect(confirmDelete).toBeDisabled()
  });
  await deletion.getByRole('button', { name: copy.Cancel, exact: true }).click();
  await expect(deletion).toBeHidden();
  await remove.click();
  await expect(deletion.getByRole('textbox')).toHaveValue('');
  await deletion.getByRole('textbox').fill(copy.DeleteConfirmationWord);
  await expectScreenshot('data-delete-confirmed', {
    ready: () => expect(confirmDelete).toBeEnabled()
  });
  await confirmDelete.click();
  await expect(deletion).toBeHidden();
  await dismissNotice({ expect }, page, copy.DataBackupDeleted);
  await expect(dialog.getByText(copy.DataEmptyTitle, { exact: true })).toBeVisible();
  await expectScreenshot('data-deleted', {
    ready: () => expect(preview).toHaveCount(0)
  });
  await dialog
    .locator('input[type="file"]')
    .and(dialog.getByLabel(copy.DataImport, { exact: true }))
    .setInputFiles({
      name: 'round-trip.studybackup',
      mimeType: 'application/octet-stream',
      buffer: Buffer.from(backup)
    });
  await expect(preview).toHaveCount(1);
  await expect(preview).toBeEnabled();
  await dismissNotice({ expect }, page, copy.DataBackupImported);
  await expectScreenshot('data-imported', {
    ready: () => expect(preview).toBeEnabled()
  });
  await page.reload();
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.DataSettingsTitle, exact: true })
    .click();
  await expect(preview).toHaveCount(1);
  await expect(preview).toBeEnabled();
  await preview.click();
  await restore.getByRole('textbox').fill(copy.DataRestoreConfirmationWord);
  await expect(accept).toBeEnabled();
  await expectScreenshot('data-restore-confirmed', {
    ready: () => expect(accept).toBeEnabled()
  });
  await accept.click();
  await expect(restore).toBeHidden();
  await dismissNotice({ expect }, page, copy.DataRestoreStaged);
  await expect(dialog.getByText(copy['DataStaterestart-required'], { exact: true })).toBeVisible();
  await expect(create).toBeDisabled();
  await expect(dialog.getByText(copy.DataRecovery, { exact: true })).toHaveCount(0);
  await expectScreenshot('data-restore-restart-required', {
    ready: () => expect(create).toBeDisabled()
  });
});
