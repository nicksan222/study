import { catalogs } from '@study/localization';
import { test } from '@study/testing';

import { seedBiology } from './biology-notebook.ts';

const copy = catalogs.english;

const body = 'Glycolysis happens in the cytoplasm and does not need oxygen.';

test.browser.use({
  aiEnabled: true,
  microphoneEnabled: true,
  permissions: ['microphone'],
  launchOptions: {
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${Bun.fileURLToPath(new URL('../../../../tooling/testing/fixtures/voice/it_it_0228.wav', import.meta.url))}`
    ]
  }
});

/** Opens the dictation note with the caret after its sentence and the desktop card open. */
async function openDictationNote({
  page,
  rpc,
  study,
  expect
}: Pick<test.browser.Context, 'page' | 'rpc' | 'study' | 'expect'>) {
  await page.goto((await seedBiology({ rpc, study }, body)).path);
  const editor = page.getByRole('textbox', { name: copy.NotePageEditor, exact: true });
  const toggle = page.getByRole('button', { name: copy.NoteActions });

  await expect(editor).toHaveText(body);
  await editor.focus();
  await page.keyboard.press('Control+End');
  await toggle.click();

  return {
    editor,
    toggle,
    card: page.getByRole('complementary', { name: copy.NoteContextPanel })
  };
}

test.browser.stable(
  'Parity notes dictating',
  async ({ page, rpc, study, microphone, expect, expectScreenshot }) => {
    await rpc.runPromise(rpc.client['voice.install']({}));
    const { editor, toggle, card } = await openDictationNote({ page, rpc, study, expect });
    const recording = await microphone.start(page);
    const stop = page.getByRole('button', { name: copy.VoiceStop, exact: true });

    await recording.setElapsed(42);
    await expectScreenshot('NotesDictating', {
      target: 'viewport',
      ready: () => expect(stop).toBeEnabled()
    });
    await toggle.click();
    await expect(card).toBeHidden();
    await expectScreenshot('NotesDictatingTablet', {
      target: 'viewport',
      ready: () => expect(stop).toBeEnabled()
    });
    await expectScreenshot('NotesDictatingPhone', {
      target: 'viewport',
      ready: () => expect(stop).toBeEnabled()
    });
    await recording.cancel();
    await expect(editor).toHaveText(body);
  }
);

test.browser.stable(
  'Parity notes transcribing',
  async ({ page, rpc, study, microphone, expect, expectScreenshot }) => {
    await rpc.runPromise(rpc.client['voice.install']({}));
    const { editor, toggle, card } = await openDictationNote({ page, rpc, study, expect });
    const recording = await microphone.start(page, {
      segments: { held: 'The net yield is two ATP and two NADH.' }
    });

    await recording.setElapsed(42);
    await recording.stop();
    await recording.segments.held.requested;
    const transcribing = page.getByRole('status', { name: copy.VoiceTranscribing, exact: true });

    await expectScreenshot('NotesTranscribing', {
      target: 'viewport',
      ready: () => expect(transcribing).toBeVisible()
    });
    await toggle.click();
    await expect(card).toBeHidden();
    await expectScreenshot('NotesTranscribingTablet', {
      target: 'viewport',
      ready: () => expect(transcribing).toBeVisible()
    });
    await expectScreenshot('NotesTranscribingPhone', {
      target: 'viewport',
      ready: () => expect(transcribing).toBeVisible()
    });
    await recording.cancel();
    await expect(editor).toHaveText(body);
  }
);

test.browser.stable(
  'Parity notes transcription failed',
  async ({ page, rpc, study, microphone, expect, expectScreenshot }) => {
    await rpc.runPromise(rpc.client['voice.install']({}));
    const { toggle, card } = await openDictationNote({ page, rpc, study, expect });
    const recording = await microphone.start(page, {
      segments: { failure: { error: 'transient' } }
    });

    await recording.setElapsed(42);
    await recording.stop();
    await recording.segments.failure.requested;
    await recording.segments.failure.deliver();
    const recovery = page.getByRole('button', { name: copy.VoiceRecoveryOptions, exact: true });
    const options = page.getByRole('dialog', { name: copy.VoiceTranscriptionFailedTitle });
    const retry = options.getByRole('button', { name: copy.Retry, exact: true });

    await recovery.click();
    await expectScreenshot('NotesTranscriptionFailed', {
      target: 'viewport',
      ready: () => expect(retry).toBeEnabled()
    });
    await options.press('Escape');
    await expect(options).toBeHidden();
    await toggle.click();
    await expect(card).toBeHidden();
    await recovery.click();
    await expectScreenshot('NotesTranscriptionFailedTablet', {
      target: 'viewport',
      ready: () => expect(retry).toBeEnabled()
    });
    await expectScreenshot('NotesTranscriptionFailedPhone', {
      target: 'viewport',
      ready: () => expect(retry).toBeEnabled()
    });
  }
);

test.browser.stable(
  'Parity notes dictation download',
  async ({ page, rpc, study, expect, expectScreenshot }) => {
    const { toggle, card } = await openDictationNote({ page, rpc, study, expect });

    await toggle.click();
    await expect(card).toBeHidden();
    await page.getByRole('button', { name: copy.VoiceStart, exact: true }).click();
    const setup = page.getByRole('dialog', { name: copy.VoiceSetupTitle });
    const download = setup.getByRole('button', { name: copy.VoiceDownload });

    await expectScreenshot('DialogDictationDownload', {
      target: setup,
      ready: () => expect(download).toBeEnabled()
    });
    await expectScreenshot('DialogDictationDownload', {
      target: setup,
      theme: 'light',
      ready: () => expect(download).toBeEnabled()
    });
    await expectScreenshot('DialogDictationDownloadPhone', {
      target: 'viewport',
      ready: () => expect(download).toBeEnabled()
    });
  }
);
