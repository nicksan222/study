import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';
import type { ErrorKind, TransformSnapshot } from '@study/server/api';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';

import { test } from '#client/test/scenarios.tsx';

const copy = catalogs.english;

const title = 'Field observations';

const connected = { 'auth.status': { signedIn: true, email: null, sharing: true } } as const;

/** What the AI models settings read when a notice opens them over the page. */
const aiSettings = {
  'settings.availableModels': { models: [] },
  'settings.refreshModelCatalog': { apiAvailable: true, chatAvailable: true }
};

const merge = (errorKind: ErrorKind | null): TransformSnapshot => ({
  id: 'document/study-notes/request',
  eventId: 'event',
  contextRequestId: 'study-notes/request',
  noteId: null,
  title,
  instruction: '',
  operations: ['summarize', 'structure'],
  resultVersionId: null,
  cancelled: false,
  errorKind,
  report: null
});

const activity = async (name: string = copy.PracticeStudyNotesActivity) => {
  const region = within(await screen.findByRole('region', { name }));

  await region.findByText(title);

  return region;
};

test.for([
  ['english', 'auth', 'AiFailureAuth'],
  ['italian', 'auth', 'AiFailureAuth'],
  ['english', 'config', 'AiFailureConfig'],
  ['english', 'model_unavailable', 'AiFailureModelUnavailable'],
  ['english', 'rate_limited', 'AiFailureRateLimited']
] as const)(
  'study notes stopped in %s by %s name the cause and open the AI settings over the page',
  async ([locale, kind, reason], { page, rpc, expect }) => {
    const words = catalogs[locale];

    rpc.given({ ...connected, ...aiSettings, 'pages.merges': [merge(kind)] });
    const { router } = await page.open('/practice/study-notes', { locale });
    const region = await activity(words.PracticeStudyNotesActivity);

    expect(region.getByText(words[reason])).toBeVisible();
    await waitFor(() => expect(region.getByRole('button', { name: words.Retry })).toBeEnabled());
    await page.user.click(region.getByRole('button', { name: words.AiReadinessOpenSettings }));

    expect(await screen.findByRole('dialog', { name: words.Settings })).toBeVisible();
    await page.user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(router.state.location.pathname).toBe('/practice/study-notes');
  }
);

test('a failure of the notes themselves offers only to try again', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ ...connected, 'pages.merges': [merge('invalid_input')] });
  await page.open('/practice/study-notes');
  const region = await activity();

  expect(region.getByText(copy.PracticeStudyNotesFailed)).toBeVisible();
  expect(region.queryByRole('button', { name: copy.AiReadinessOpenSettings })).toBeNull();
  await waitFor(() => expect(region.getByRole('button', { name: copy.Retry })).toBeEnabled());
});

test('trying again waits for an AI provider, in the row and in its menu, and cancelling does not', async ({
  page,
  rpc,
  expect
}) => {
  rpc.given({ 'pages.merges': [merge('transient')] });
  await page.open('/practice/study-notes');
  const region = await activity();

  expect(await region.findByText(copy.AiReadinessSetup)).toBeVisible();
  expect(region.getByRole('button', { name: copy.Retry })).toBeDisabled();
  expect(region.getByRole('button', { name: copy.Cancel })).toBeEnabled();

  fireEvent.contextMenu(region.getByText(title));
  expect(await screen.findByRole('menuitem', { name: copy.Retry })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  expect(screen.getByRole('menuitem', { name: copy.Cancel })).not.toHaveAttribute('aria-disabled');
});

test.for([
  ['auth', copy.AiFailureAuth, 1],
  ['transient', copy.ActionError, 0],
  ['invalid_input', copy.ActionError, 0]
] as const)(
  'a retry refused with %s is not reported as content that failed to load',
  async ([kind, reason, settings], { page, rpc, expect }) => {
    rpc.given({ ...connected, 'pages.merges': [merge('internal')] });
    rpc.handle({
      'pages.retryTransform': () => {
        throw new StudyError(kind, 'Refused');
      }
    });
    await page.open('/practice/study-notes');
    const region = await activity();

    await waitFor(() => expect(region.getByRole('button', { name: copy.Retry })).toBeEnabled());
    await page.user.click(region.getByRole('button', { name: copy.Retry }));

    expect(await region.findByText(reason)).toBeVisible();
    expect(region.queryByText(copy.ReaderReadFailed)).toBeNull();
    expect(region.queryAllByRole('button', { name: copy.AiReadinessOpenSettings })).toHaveLength(
      settings
    );
  }
);

test.for(['transient', 'auth'] as const)(
  'notes still being written say that cancelling them failed with %s',
  async (kind, { page, rpc, expect }) => {
    rpc.given({ ...connected, 'pages.merges': [merge(null)] });
    rpc.handle({
      'pages.cancelTransform': () => {
        throw new StudyError(kind, 'Refused');
      }
    });
    await page.open('/practice/study-notes');
    const region = await activity();

    await page.user.click(region.getByRole('button', { name: copy.Cancel }));

    expect(await region.findByText(copy.ActionError)).toBeVisible();
  }
);
