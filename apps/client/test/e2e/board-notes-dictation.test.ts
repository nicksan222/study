import { catalogs } from '@study/localization';

import { seedBiology } from './biology-notebook.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

const body = 'Glycolysis happens in the cytoplasm and does not need oxygen.';

test.use({
  aiEnabled: true,
  microphoneEnabled: true,
  permissions: ['microphone'],
  recordedMicrophone: true
});

/** Opens the dictation note with the caret after its sentence and the desktop card open. */
async function openDictationNote({
  page,
  rpc,
  study,
  expect
}: Pick<BrowserFixtures, 'page' | 'rpc' | 'study' | 'expect'>) {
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

test('Board notes dictating', async ({
  page,
  rpc,
  study,
  microphone,
  expect,
  expectScreenshot,
  setDevice
}) => {
  await rpc.client.voice.install({});
  const { editor, toggle, card } = await openDictationNote({ page, rpc, study, expect });
  const stop = page.getByRole('button', { name: copy.VoiceStop, exact: true });
  const elapsed = page.getByRole('group', { name: copy.VoiceTitle }).locator('time');

  // Each device records afresh: one long recording would reach a chunk boundary under load.
  for (const device of ['desktop', 'tablet', 'phone'] as const) {
    await setDevice(device);
    const recording = await microphone.start(page);

    await recording.setElapsed(42);
    await expectScreenshot('dictating', {
      ready: async () => {
        await expect(stop).toBeEnabled();
        await expect(elapsed).toHaveText('0:42');
      }
    });
    await recording.cancel();
    // The next recording starts its timer from the mocked clock.
    await recording.setElapsed(0);
    await expect(editor).toHaveText(body);

    if (device === 'desktop') {
      await toggle.click();
      await expect(card).toBeHidden();
    }
  }
});

test('Board notes transcribing', async ({
  page,
  rpc,
  study,
  microphone,
  expect,
  expectScreenshot,
  setDevice
}) => {
  await rpc.client.voice.install({});
  const { editor, toggle, card } = await openDictationNote({ page, rpc, study, expect });
  const recording = await microphone.start(page, {
    segments: { held: 'The net yield is two ATP and two NADH.' }
  });

  await recording.setElapsed(42);
  await recording.stop();
  await recording.segments.held.requested;
  const transcribing = page.getByRole('status', { name: copy.VoiceTranscribing, exact: true });

  await expectScreenshot('transcribing', {
    ready: () => expect(transcribing).toBeVisible()
  });
  await toggle.click();
  await expect(card).toBeHidden();
  await setDevice('tablet');
  await expectScreenshot('transcribing', {
    ready: () => expect(transcribing).toBeVisible()
  });
  await setDevice('phone');
  await expectScreenshot('transcribing', {
    ready: () => expect(transcribing).toBeVisible()
  });
  await recording.cancel();
  await expect(editor).toHaveText(body);
});

test('Board notes transcription failed', async ({
  page,
  rpc,
  study,
  microphone,
  expect,
  expectScreenshot,
  setDevice
}) => {
  await rpc.client.voice.install({});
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
  await expectScreenshot('transcription-failed', {
    ready: () => expect(retry).toBeEnabled()
  });
  await options.press('Escape');
  await expect(options).toBeHidden();
  await toggle.click();
  await expect(card).toBeHidden();
  await recovery.click();
  await setDevice('tablet');
  await expectScreenshot('transcription-failed', {
    ready: () => expect(retry).toBeEnabled()
  });
  await setDevice('phone');
  await expectScreenshot('transcription-failed', {
    ready: () => expect(retry).toBeEnabled()
  });
});

test('Board notes dictation download', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  setTheme
}) => {
  const { toggle, card } = await openDictationNote({ page, rpc, study, expect });

  await toggle.click();
  await expect(card).toBeHidden();
  await page.getByRole('button', { name: copy.VoiceStart, exact: true }).click();
  const setup = page.getByRole('dialog', { name: copy.VoiceSetupTitle });
  const download = setup.getByRole('button', { name: copy.VoiceDownload });

  await expectScreenshot('dictation-download', {
    ready: () => expect(download).toBeEnabled()
  });
  await setTheme('light');
  await expectScreenshot('dictation-download', {
    ready: () => expect(download).toBeEnabled()
  });
  await setTheme('dark');
  await setDevice('phone');
  await expectScreenshot('dictation-download', {
    ready: () => expect(download).toBeEnabled()
  });
});
