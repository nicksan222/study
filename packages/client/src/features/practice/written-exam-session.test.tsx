import { catalogs } from '@study/localization';
import { defaultQuizSettings, projectSchema, StudyError, summarySchema } from '@study/server/api';
import type { ErrorKind } from '@study/server/api';
import { screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vite-plus/test';

import { authoredPage } from '#client/features/document-editing/test-support.ts';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

const openAiSettings = vi.fn();

const en = catalogs.english;

const question = 'How does mitosis preserve the number of chromosomes?';

const draft = 'Copied.';

test.beforeEach(async ({ moduleMocks }) => {
  openAiSettings.mockClear();
  Element.prototype.scrollTo = vi.fn();
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => 'ready' }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/ai-settings-dialog.ts', () => ({
      openAiSettings,
      closeAiSettings: vi.fn(),
      useAiSettingsOpen: () => false
    }))
  );
  await Promise.all([
    import('#client/app/router.ts'),
    import('#client/pages/practice/page.tsx'),
    import('./written-exam-session')
  ]);
});

/** Opens an exam whose next turn the returned mock decides. */
async function openExam(
  { page, rpc }: Pick<ClientTestContext, 'page' | 'rpc'>,
  { archived = false } = {}
) {
  const { user } = page;
  const turn = vi
    .fn<StudyClient['materials.writtenExam']>()
    .mockResolvedValueOnce({ kind: 'opening', concept: 'Mitosis', question });
  const biology = projectSchema.parse({
    id: 1n,
    name: 'Biology',
    examOn: null,
    createdAt: 1n,
    updatedAt: 1n
  });
  const source = summarySchema.parse({
    id: 8n,
    projectIds: [1n],
    title: 'Cell division',
    description: null,
    createdAt: 1n,
    updatedAt: 1n,
    archivedAt: null,
    headVersionId: 8n,
    sections: 0
  });

  rpc.given({
    'projects.list': { items: [biology], next: null },
    'projects.get': biology,
    'settings.quizSettings': defaultQuizSettings,
    'pages.list': { items: [source], nextCursor: null },
    'pages.get': { ...source, archivedAt: archived ? 2n : null, version: null },
    'pages.version': authoredPage(8n, 'Cells divide.', 8n).version!
  });
  rpc.handle({ 'materials.writtenExam': turn });
  await page.open('/practice?project=1');
  const launcher = () =>
    within(screen.getByRole('main')).getByRole('button', { name: en.PracticeGenerate });

  await waitFor(() => {
    if (launcher().hasAttribute('disabled')) throw new Error('Waiting for the subject');
  });
  await user.click(launcher());
  const setup = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

  await user.click(setup.getByRole('radio', { name: en.WrittenExam }));
  await setup.findByRole('switch', { name: 'Cell division' });
  await user.click(setup.getByRole('button', { name: en.WrittenExamStart }));
  const exam = within(await screen.findByRole('region', { name: en.WrittenExam }));

  return { user, turn, exam, answer: exam.getByRole('textbox', { name: en.StudyChatMessage }) };
}

const providerFailures: [ErrorKind, string][] = [
  ['auth', en.AiFailureAuth],
  ['model_unavailable', en.AiFailureModelUnavailable],
  ['rate_limited', en.AiFailureRateLimited]
];

for (const [kind, cause] of providerFailures)
  test(`explains a ${kind} turn and repeats it without leaving the exam`, async ({
    page,
    rpc,
    expect
  }) => {
    const { user, turn, exam, answer } = await openExam({ page, rpc });

    turn.mockRejectedValueOnce(new StudyError(kind, 'Provider failure'));
    await user.type(answer, `${draft}{Enter}`);
    const failure = within(await exam.findByRole('alert', { name: en.WrittenExamTurnError }));

    expect(failure.getByText(cause)).toBeVisible();
    await user.click(failure.getByRole('button', { name: en.AiReadinessOpenSettings }));
    expect(openAiSettings).toHaveBeenCalledOnce();
    expect(exam.getByText(question)).toBeVisible();
    expect(answer).toHaveValue(draft);

    turn.mockResolvedValueOnce({ kind: 'question', question: 'And then?', reply: 'Right.' });
    await user.click(failure.getByRole('button', { name: en.Retry }));
    await exam.findByText(/And then\?/u);
    expect(turn.mock.calls[2]?.[0]).toEqual(turn.mock.calls[1]?.[0]);
    expect(exam.queryByRole('alert')).not.toBeInTheDocument();
  });

test('repeats a failed hint rather than sending the draft', async ({ page, rpc, expect }) => {
  const { user, turn, exam, answer } = await openExam({ page, rpc });

  turn.mockRejectedValueOnce(new StudyError('transient', 'No reply'));
  await user.type(answer, draft);
  await user.click(exam.getByRole('button', { name: en.PracticeActions }));
  await user.click(await screen.findByRole('button', { name: en.WrittenExamHint }));
  const failure = within(await exam.findByRole('alert', { name: en.WrittenExamTurnError }));

  turn.mockResolvedValueOnce({ kind: 'hint', message: 'Think of the copies.' });
  await user.click(failure.getByRole('button', { name: en.Retry }));
  await exam.findByText('Think of the copies.');
  expect(turn.mock.calls[2]?.[0].step.kind).toBe('hint');
  expect(answer).toHaveValue(draft);
});

test('does not call a selected page unavailable when the provider rejects the request', async ({
  page,
  rpc,
  expect
}) => {
  const { user, turn, exam, answer } = await openExam({ page, rpc });

  turn.mockRejectedValueOnce(new StudyError('invalid_input', 'Bad request'));
  await user.type(answer, `${draft}{Enter}`);
  const failure = within(await exam.findByRole('alert', { name: en.WrittenExamTurnError }));

  expect(failure.getByRole('button', { name: en.Retry })).toBeEnabled();
  expect(exam.queryByText(en.WrittenExamSourceUnavailable)).not.toBeInTheDocument();
});

test('names a selected page that was archived during the exam', async ({ page, rpc, expect }) => {
  const { user, turn, exam, answer } = await openExam({ page, rpc }, { archived: true });

  turn.mockRejectedValueOnce(new StudyError('invalid_input', 'Unpublished version'));
  await user.type(answer, `${draft}{Enter}`);
  const failure = within(await exam.findByRole('alert', { name: en.WrittenExamSourceUnavailable }));

  expect(failure.getByRole('button', { name: en.Retry })).toBeEnabled();
  expect(failure.getByRole('button', { name: en.WrittenExamExit })).toBeEnabled();
  expect(answer).toHaveValue(draft);
});
