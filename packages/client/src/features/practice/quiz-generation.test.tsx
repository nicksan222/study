import { catalogs } from '@study/localization';
import {
  materialGenerationSchema,
  StudyError,
  materialDetailSchema,
  materialVersionDetailSchema,
  summarySchema,
  projectSchema,
  noteSchema,
  studyNotesInstructionLimit,
  defaultQuizSettings
} from '@study/server/api';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as MaterialFixturesModule from '#client/features/material-library/test/support.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import type * as Host from '#client/lib/host.ts';
import { readyVoiceStatus } from '#client/test/page-values.ts';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

let materialFixtures: typeof MaterialFixturesModule;

let readiness: { state: string };

let cancelCapture: () => void;

const en = catalogs.english;

function rpcFixture({ vi }: Pick<ClientTestContext, 'vi'>, linked = true) {
  const rpc = materialFixtures.materialRpc({ vi });

  rpc['projects.list'].mockReturnValue(
    Promise.resolve({
      items: [
        projectSchema.parse({
          id: 1n,
          name: 'Mathematics',
          examOn: null,
          createdAt: 1n,
          updatedAt: 1n
        })
      ],
      next: null
    })
  );
  const version = materialVersionDetailSchema.parse({
    ...materialFixtures.learningVersion(102n),
    inputs: linked
      ? [
          { kind: 'page', versionId: 8n },
          { kind: 'source', sourceId: 7n, revision: 1n, snapshotId: 9n }
        ]
      : [],
    kind: 'quiz',
    content: {
      kind: 'quiz',
      questions: [
        {
          id: 3n,
          position: 0n,
          kind: 'open',
          prompt: 'Explain prime numbers',
          explanation: 'Prime numbers have two divisors',
          referenceAnswer: 'Two divisors'
        }
      ]
    }
  });
  const material = materialDetailSchema.parse({
    id: 41n,
    kind: 'quiz',
    title: 'Number theory',
    projectIds: [1n],
    created_at: 1n,
    updated_at: 1n,
    archived_at: null,
    version,
    latestPublishedVersion: version,
    latestDraftVersion: null
  });

  rpc['pages.list'].mockReturnValue(
    Promise.resolve({
      items: [
        summarySchema.parse({
          id: 8n,
          projectIds: [1n],
          title: 'Prime numbers notes',
          description: null,
          createdAt: 1n,
          updatedAt: 1n,
          archivedAt: null,
          headVersionId: 8n,
          sections: 0
        })
      ],
      nextCursor: null
    })
  );
  rpc['materials.get'].mockReturnValue(Promise.resolve(material));
  rpc['materials.version'].mockReturnValue(
    Promise.resolve({
      ...version,
      id: materialVersionDetailSchema.parse({ ...version, id: 200n }).id,
      material_id: materialDetailSchema.parse({ ...material, id: 42n }).id
    })
  );

  return {
    ...rpc,
    'notes.list': () => Promise.resolve({ items: [], next: null }),
    'sources.list': vi
      .fn<StudyClient['sources.list']>()
      .mockReturnValue(Promise.resolve({ items: [], next: null })),
    'settings.quizSettings': vi
      .fn<StudyClient['settings.quizSettings']>()
      .mockReturnValue(
        Promise.resolve({ ...defaultQuizSettings, questionCount: 3, choiceCount: 2 })
      ),
    'materials.requestMaterialGeneration': vi
      .fn<StudyClient['materials.requestMaterialGeneration']>()
      .mockImplementation((input) =>
        Promise.resolve(materialGenerationSchema.parse({ id: 'generation-1', ...input }))
      ),
    'materials.materialGeneration': vi
      .fn<StudyClient['materials.materialGeneration']>()
      .mockImplementation(() =>
        Promise.resolve({
          id: 'generation-1',
          projectId: material.projectIds[0],
          title: 'Number theory',
          kind: 'quiz',
          inputs: version.inputs,
          cancelled: false,
          errorKind: null,
          resultVersionId: materialVersionDetailSchema.parse({
            ...version,
            id: 200n
          }).id
        })
      )
  };
}

test.beforeEach(async ({ moduleMocks }) => {
  readiness = { state: 'ready' };
  cancelCapture = vi.fn();

  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => readiness.state }))
  );
  moduleMocks.use(
    vi.doMock('#client/lib/host.ts', async (load) => ({
      ...(await load<typeof Host>()),
      microphoneAvailable: () => true,
      captureMicrophone: async () => ({ stop: async () => [0.4], cancel: cancelCapture })
    }))
  );
  moduleMocks.use(
    vi.doMock('#client/features/agent-progress', () => ({
      AgentProgress: () => <div>Leaked generation activity</div>
    }))
  );
  materialFixtures = await import('#client/features/material-library/test/support.tsx');
});

test('closing Customize cancels dictation and retains the practice prompt', async ({ expect }) => {
  const user = userEvent.setup();
  const rpc = {
    ...rpcFixture({ vi }),
    'voice.status': () => Promise.resolve(readyVoiceStatus),
    'settings.voiceSettings': () => Promise.resolve({ filterSilence: true })
  };

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));
  const customize = dialog.getByText(en.PracticeCustomize);

  await user.click(customize);
  await user.type(dialog.getByRole('textbox', { name: en.PracticeGeneratePrompt }), 'My prompt');
  await user.click(await dialog.findByRole('button', { name: en.VoiceStart }));
  await dialog.findByRole('button', { name: en.VoiceStop });
  await user.click(customize);
  await waitFor(() => expect(cancelCapture).toHaveBeenCalledOnce());
  await user.click(customize);
  expect(dialog.getByRole('textbox', { name: en.PracticeGeneratePrompt })).toHaveValue('My prompt');
  expect(dialog.queryByRole('button', { name: en.VoiceStop })).not.toBeInTheDocument();
});

test('retries generation only after the final dictation segment reaches its prompt', async ({
  expect
}) => {
  const user = userEvent.setup();
  const recognition = Promise.withResolvers<{ text: string }>();
  const transcribe = vi.fn(() => recognition.promise);
  const rpc = {
    ...rpcFixture({ vi }),
    'voice.status': () => Promise.resolve(readyVoiceStatus),
    'voice.transcribe': transcribe,
    'settings.voiceSettings': () => Promise.resolve({ filterSilence: true })
  };

  const request = rpc['materials.requestMaterialGeneration'];

  request.mockImplementationOnce(() => Promise.reject(new StudyError('transient', 'Try again')));
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));
  const generate = dialog.getByRole('button', { name: en.PracticeGenerateStart });

  await waitFor(() => expect(generate).toBeEnabled());
  await user.click(generate);
  await dialog.findByRole('alert', { name: en.QuizGenerateError });
  expect(generate).toBeEnabled();
  await user.click(dialog.getByText(en.PracticeCustomize));
  await user.click(await dialog.findByRole('button', { name: en.VoiceStart }));
  await user.click(await dialog.findByRole('button', { name: en.VoiceStop }));
  await waitFor(() => expect(transcribe).toHaveBeenCalledOnce());
  expect(generate).toBeDisabled();
  await user.click(generate);
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => recognition.resolve({ text: 'Spoken instructions' }));
  await waitFor(() => expect(generate).toBeEnabled());
  await user.click(generate);
  await waitFor(() =>
    expect(request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ instruction: 'Spoken instructions' })
    )
  );
});

test('explains the missing provider setup from an enabled launcher', async ({ expect }) => {
  readiness.state = 'setup';
  const rpc = rpcFixture({ vi });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  const launcher = await screen.findByRole('button', { name: en.PracticeGenerateFromPages });

  expect(launcher).toBeEnabled();
  await user.click(launcher);
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

  expect(dialog.getByText(en.AiReadinessSetup)).toBeVisible();
  expect(
    dialog.getByRole('button', { name: new RegExp(en.AiReadinessOpenSettings) })
  ).toBeEnabled();
  expect(dialog.getByRole('button', { name: en.PracticeGenerateStart })).toBeDisabled();
  expect(rpc['materials.requestMaterialGeneration']).not.toHaveBeenCalled();
});

for (const { option, title, operation } of [
  {
    option: en.SidebarQuiz,
    title: en.QuizGenerateError,
    operation: 'materials.requestMaterialGeneration'
  },
  {
    option: en.PracticeStudyNotes,
    title: en.PracticeStudyNotesError,
    operation: 'pages.generateStudyNotes'
  },
  { option: en.WrittenExam, title: en.WrittenExamStartError, operation: 'materials.writtenExam' }
] as const)
  test(`names the provider problem when ${option} cannot start`, async ({ expect }) => {
    const request = vi.fn(() => Promise.reject(new StudyError('config', 'No model')));
    const user = userEvent.setup();

    materialFixtures.mountLibraryRoute(
      { render, rpcHandlersTransport, vi },
      '/practice/41?project=1',
      { ...rpcFixture({ vi }), [operation]: request }
    );
    await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
    const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

    await user.click(dialog.getByRole('radio', { name: option }));
    const start = dialog.getByRole('button', {
      name: option === en.WrittenExam ? en.WrittenExamStart : en.PracticeGenerateStart
    });

    await waitFor(() => expect(start).toBeEnabled());
    await user.click(start);
    const failure = within(await dialog.findByRole('alert', { name: title }));

    expect(failure.getByText(en.AiFailureConfig)).toBeVisible();
    expect(failure.getByRole('button', { name: en.AiReadinessOpenSettings })).toBeEnabled();
    expect(dialog.queryByRole('button', { name: en.Retry })).not.toBeInTheDocument();
    await user.click(start);
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  });

test('does not blame the provider when a queued request never reached it', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const user = userEvent.setup();

  rpc['materials.requestMaterialGeneration'].mockRejectedValue(
    new StudyError('transient', 'Transport failed')
  );
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

  await user.click(dialog.getByRole('button', { name: en.PracticeGenerateStart }));
  const failure = within(await dialog.findByRole('alert', { name: en.QuizGenerateError }));

  expect(failure.queryByText(en.AiFailureTransient)).not.toBeInTheDocument();
  expect(
    failure.queryByRole('button', { name: en.AiReadinessOpenSettings })
  ).not.toBeInTheDocument();
});

test('requires a subject before offering practice generation', async ({ expect }) => {
  const rpc = rpcFixture({ vi });

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/practice', rpc);
  expect(await screen.findByRole('button', { name: en.PracticeGenerate })).toBeDisabled();
  expect(rpc['materials.requestMaterialGeneration']).not.toHaveBeenCalled();
});

test('starts generation with saved settings and closes the dialog', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
  await waitFor(() =>
    expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: 1n,
        inputs: [{ kind: 'page', versionId: 8n }],
        quizConfig: {
          questionCount: 3,
          choiceCount: 2,
          questionKind: 'mixed',
          difficulty: 'balanced'
        }
      })
    )
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
  expect(rpc['materials.materialGeneration']).toHaveBeenCalledWith({ requestId: 'generation-1' });
});

test('keeps a rejected start recoverable without closing the dialog', async ({ expect }) => {
  const rpc = rpcFixture({ vi });

  rpc['materials.requestMaterialGeneration'].mockImplementationOnce(() =>
    Promise.reject(new StudyError('internal', 'Not available'))
  );
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );

  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
  await within(dialog).findByText(en.QuizGenerateError);
  expect(within(dialog).getByRole('radio', { name: en.SidebarQuiz })).toBeEnabled();
  expect(within(dialog).queryByText(en.QuizGenerating)).toBeNull();
  await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
  expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledTimes(2);
  expect(rpc['materials.requestMaterialGeneration'].mock.calls[1]?.[0]).toEqual(
    rpc['materials.requestMaterialGeneration'].mock.calls[0]?.[0]
  );
  expect(rpc['materials.materialGeneration']).toHaveBeenLastCalledWith({
    requestId: 'generation-1'
  });
});

test('moves the practice kind with arrow keys across one radio group', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );

  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });
  const kinds = within(dialog).getByRole('radiogroup', { name: en.PracticeGenerateKind });
  const radios = within(kinds).getAllByRole('radio');
  const quiz = within(kinds).getByRole('radio', { name: en.SidebarQuiz });
  const flashcards = within(kinds).getByRole('radio', { name: en.Flashcards });
  const exam = within(kinds).getByRole('radio', { name: en.WrittenExam });

  expect(within(kinds).queryByRole('radio', { name: en.Shorts })).toBeNull();

  // Only the checked tile is a tab stop, so Tab enters and leaves the group once.
  expect(radios.filter((radio) => radio.tabIndex === 0)).toEqual([quiz]);
  quiz.focus();
  await user.keyboard('{ArrowRight}');
  expect(flashcards).toHaveFocus();
  expect(flashcards).toBeChecked();
  expect(radios.filter((radio) => radio.tabIndex === 0)).toEqual([flashcards]);
  // The exercise and study sections share one group, so End reaches the last study kind.
  await user.keyboard('{End}');
  expect(exam).toHaveFocus();
  expect(exam).toBeChecked();
  await user.keyboard('{ArrowDown}');
  expect(quiz).toHaveFocus();
  expect(quiz).toBeChecked();
  await user.keyboard('{ArrowUp}');
  expect(exam).toBeChecked();
  await user.keyboard('{Home}');
  expect(quiz).toHaveFocus();
  expect(quiz).toBeChecked();
});

test('selects subject notes to create a quiz when the existing material has no provenance', async ({
  expect
}) => {
  const rpc = rpcFixture({ vi }, false);
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });
  const create = within(dialog).getByRole('button', { name: en.PracticeGenerateStart });

  const document = await within(dialog).findByRole('switch', { name: 'Prime numbers notes' });

  expect(document).toBeChecked();
  expect(create).toBeEnabled();
  await user.click(document);
  expect(create).toBeDisabled();
  await user.click(document);
  expect(create).toBeEnabled();
  await user.click(create);
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
  expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ inputs: [{ kind: 'page', versionId: 8n }] })
  );
});

test('generates flashcards from explicitly loaded pages with optional filtering', async ({
  expect
}) => {
  const rpc = rpcFixture({ vi }, false);
  const first = rpc['pages.list'].getMockImplementation()!;
  const original = rpc['materials.version'].getMockImplementation()!;
  const extra = summarySchema.parse({
    id: 9n,
    projectIds: [1n],
    title: 'Index notes',
    description: null,
    createdAt: 1n,
    updatedAt: 1n,
    archivedAt: null,
    headVersionId: 9n,
    sections: 0
  });

  rpc['pages.list'].mockImplementation((input) =>
    input.cursor || (input.limit ?? 0) > 30
      ? first(input).then((page) => ({ items: [...page.items, extra], nextCursor: null }))
      : first(input).then((page) => ({ ...page, nextCursor: extra.id }))
  );
  rpc['materials.version'].mockImplementation((input) =>
    original(input).then((version) => ({
      ...version,
      kind: 'flashcards' as const,
      content: { kind: 'flashcards' as const, cards: [] }
    }))
  );
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice?project=1',
    rpc
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: en.PracticeGenerate })).toBeEnabled()
  );
  await user.click(screen.getByRole('button', { name: en.PracticeGenerate }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  await user.click(await within(dialog).findByRole('button', { name: en.LibraryMore }));
  const selected = await within(dialog).findByRole('switch', { name: 'Index notes' });

  expect(selected).toBeChecked();
  const prime = within(dialog).getByRole('switch', { name: 'Prime numbers notes' });

  expect(prime).toBeChecked();
  await user.click(prime);
  await user.click(within(dialog).getByRole('radio', { name: en.Flashcards }));
  await user.click(within(dialog).getByText(en.PracticeCustomize));
  await user.type(
    within(dialog).getByRole('textbox', { name: en.PracticeGeneratePrompt }),
    'Focus on index tradeoffs.'
  );
  await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
  await waitFor(() =>
    expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        kind: 'flashcards',
        autoTitle: true,
        instruction: 'Focus on index tradeoffs.',
        inputs: [{ kind: 'page', versionId: 9n }],
        quizConfig: undefined
      })
    )
  );
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
});

test('closes after acceptance while generation remains pending and can open a fresh form', async ({
  expect
}) => {
  const rpc = rpcFixture({ vi });

  rpc['materials.materialGeneration'].mockReturnValue(new Promise<never>(() => {}));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
  expect(screen.queryByText('Leaked generation activity')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: en.PracticeGenerateFromPages })).toHaveAttribute(
    'aria-busy',
    'true'
  );
  await user.click(screen.getByRole('button', { name: en.PracticeGenerateFromPages }));
  const fresh = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  expect(within(fresh).getByRole('button', { name: en.PracticeGenerateStart })).toBeEnabled();
  expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledTimes(1);
});

test('late quiz acceptance leaves a newly opened exam setup intact', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const accepted = Promise.withResolvers<void>();
  const request = rpc['materials.requestMaterialGeneration'].getMockImplementation()!;

  rpc['materials.requestMaterialGeneration'].mockImplementation((input) =>
    accepted.promise.then(() => request(input))
  );
  rpc['materials.materialGeneration'].mockReturnValue(new Promise<never>(() => {}));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });
  const start = within(dialog).getByRole('button', { name: en.PracticeGenerateStart });

  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await waitFor(() => expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledOnce());
  await user.click(within(dialog).getByText(en.Close, { exact: true }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeGenerate })).not.toBeInTheDocument()
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const fresh = await screen.findByRole('dialog', { name: en.PracticeGenerate });

  await user.click(within(fresh).getByRole('radio', { name: en.WrittenExam }));
  accepted.resolve();
  await waitFor(() => expect(rpc['materials.materialGeneration']).toHaveBeenCalled());
  expect(fresh).toBeVisible();
  expect(within(fresh).getByRole('radio', { name: en.WrittenExam })).toBeChecked();
});

const savedPractice = { questionCount: 7, difficulty: 'challenging' } as const;

const inheritedPractice = { questionCount: 3, difficulty: 'balanced' } as const;

for (const [kind, label, saved] of [
  ['fill_blank', en.PracticeFillBlank, true],
  ['matching', en.PracticeMatching, true],
  ['ordering', en.PracticeOrdering, true],
  ['true_false', en.PracticeTrueFalse, true],
  ['ordering', en.PracticeOrdering, false],
  ['true_false', en.PracticeTrueFalse, false]
] as const)
  test(`generates ${kind} practice with ${saved ? 'its saved' : 'inherited'} defaults`, async ({
    expect
  }) => {
    const rpc = rpcFixture({ vi });

    if (saved)
      rpc['settings.quizSettings'].mockReturnValue(
        Promise.resolve({
          ...defaultQuizSettings,
          questionCount: 3,
          choiceCount: 2,
          practice: { [kind]: savedPractice }
        })
      );

    const user = userEvent.setup();

    materialFixtures.mountLibraryRoute(
      { render, rpcHandlersTransport, vi },
      '/practice/41?project=1',
      rpc
    );
    await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
    const dialog = await screen.findByRole('dialog', { name: en.PracticeGenerate });

    await user.click(within(dialog).getByRole('radio', { name: label }));
    await user.click(within(dialog).getByRole('button', { name: en.PracticeGenerateStart }));
    await waitFor(() =>
      expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          kind: 'quiz',
          title: label,
          autoTitle: true,
          quizConfig: {
            ...(saved ? savedPractice : inheritedPractice),
            choiceCount: 2,
            questionKind: kind
          }
        })
      )
    );
  });

test('waits for the selected notebook before starting a quiz with the other sources', async ({
  expect
}) => {
  const pending = Promise.withResolvers<void>();
  const input = { kind: 'note' as const, contextId: 'be1f8dca-8824-4f7a-81ee-14bac106e224' };
  const notebook = noteSchema.parse({
    id: noteSchema.shape.id.parse(7n),
    title: 'Field notebook',
    titleSource: 'user',
    archivedAt: null,
    createdAt: 1n,
    updatedAt: 1n,
    projectIds: []
  });
  const rpc = {
    ...rpcFixture({ vi }),
    'notes.list': () => Promise.resolve({ items: [notebook], next: null }),
    'notes.captureStudyEvidence': () => pending.promise.then(() => input)
  };
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));
  const start = dialog.getByRole('button', { name: en.PracticeGenerateStart });

  await waitFor(() => expect(start).toBeEnabled());
  await user.click(await dialog.findByRole('switch', { name: notebook.title }));
  expect(start).toBeDisabled();
  expect(dialog.getByRole('switch', { name: 'Prime numbers notes' })).toHaveAttribute(
    'aria-disabled',
    'true'
  );
  await user.click(start);
  expect(rpc['materials.requestMaterialGeneration']).not.toHaveBeenCalled();

  pending.resolve();
  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await waitFor(() => expect(rpc['materials.requestMaterialGeneration']).toHaveBeenCalledOnce());
  expect(rpc['materials.requestMaterialGeneration'].mock.calls[0]?.[0].inputs).toContainEqual(
    input
  );
});

test('explains why a retained quiz instruction is too long for study notes', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));
  const start = dialog.getByRole('button', { name: en.PracticeGenerateStart });

  await user.click(dialog.getByText(en.PracticeCustomize));
  const instruction = dialog.getByRole('textbox', { name: en.PracticeGeneratePrompt });

  fireEvent.change(instruction, {
    target: { value: 'a'.repeat(studyNotesInstructionLimit + 1) }
  });
  await user.click(dialog.getByRole('radio', { name: en.PracticeStudyNotes }));
  expect(start).toBeDisabled();
  expect(dialog.getByText(en.PracticeStudyNotesInstructionLimit)).toBeVisible();
  fireEvent.change(instruction, { target: { value: 'Organize by topic.' } });
  await waitFor(() => expect(start).toBeEnabled());
});

test('keeps page deselections when changing another page on the next window', async ({
  expect
}) => {
  const rpc = rpcFixture({ vi });
  const original = rpc['pages.list'].getMockImplementation()!;
  const other = summarySchema.parse({
    id: 9n,
    projectIds: [1n],
    title: 'Second window page',
    description: null,
    createdAt: 1n,
    updatedAt: 1n,
    archivedAt: null,
    headVersionId: 9n,
    sections: 0
  });

  rpc['pages.list'].mockImplementation((input) =>
    input.cursor
      ? Promise.resolve({ items: [other], nextCursor: null })
      : original(input).then((page) => ({ ...page, nextCursor: other.id }))
  );
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

  await user.click(await dialog.findByRole('switch', { name: 'Prime numbers notes' }));

  for (const limit of [60, 90, 100]) {
    await user.click(await dialog.findByRole('button', { name: en.LibraryMore }));
    expect(rpc['pages.list']).toHaveBeenCalledWith(expect.objectContaining({ limit }));
  }

  await user.click(await dialog.findByRole('button', { name: en.LibraryMore }));
  await user.click(await dialog.findByRole('switch', { name: other.title }));
  await user.click(dialog.getByRole('button', { name: en.LibraryPrevious }));
  expect(await dialog.findByRole('switch', { name: 'Prime numbers notes' })).not.toBeChecked();
});

test('selects and clears one group of sources without touching the others', async ({ expect }) => {
  const notebooks = [1n, 2n].map((id) =>
    noteSchema.parse({
      id,
      title: `Notebook ${id}`,
      titleSource: 'user',
      archivedAt: null,
      createdAt: 1n,
      updatedAt: 1n,
      projectIds: []
    })
  );
  const contexts = ['be1f8dca-8824-4f7a-81ee-14bac106e224', 'be1f8dca-8824-4f7a-81ee-14bac106e225'];
  const rpc = {
    ...rpcFixture({ vi }),
    'notes.list': () => Promise.resolve({ items: notebooks, next: null }),
    'notes.captureStudyEvidence': ({ noteId }: { noteId: bigint }) =>
      Promise.resolve({ kind: 'note' as const, contextId: contexts[Number(noteId) - 1]! })
  };
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));
  const page = await dialog.findByRole('switch', { name: 'Prime numbers notes' });
  const allNotes = await dialog.findByRole('button', { name: `Select all: ${en.Notes}` });

  await user.click(allNotes);
  await waitFor(() => expect(dialog.getByRole('switch', { name: 'Notebook 2' })).toBeChecked());
  expect(dialog.getByRole('switch', { name: 'Notebook 1' })).toBeChecked();
  expect(page).toBeChecked();
  expect(dialog.getByText('3 of 20 selected')).toBeVisible();

  await user.click(dialog.getByRole('button', { name: `Select none: ${en.SourcePage}` }));
  expect(page).not.toBeChecked();
  expect(dialog.getByText('2 of 20 selected')).toBeVisible();

  await user.click(dialog.getByRole('button', { name: `Select none: ${en.Notes}` }));
  expect(dialog.getByRole('switch', { name: 'Notebook 1' })).not.toBeChecked();

  await user.click(dialog.getByRole('button', { name: `Select all: ${en.SourcePage}` }));
  expect(page).toBeChecked();

  const clear = dialog.getByRole('button', { name: en.PracticeClearSources });

  await user.click(clear);
  expect(page).not.toBeChecked();
  expect(dialog.getByText('0 of 20 selected')).toBeVisible();
  expect(clear).toBeDisabled();
});

test('stops selecting a group at the source limit', async ({ expect }) => {
  const rpc = rpcFixture({ vi });
  const original = rpc['pages.list'].getMockImplementation()!;

  rpc['pages.list'].mockImplementation(async (input) => {
    const page = await original(input);

    return {
      ...page,
      items: Array.from({ length: 22 }, (_, index) =>
        summarySchema.parse({
          ...page.items[0],
          id: BigInt(index + 8),
          headVersionId: BigInt(index + 8),
          title: `Chapter ${index + 1}`
        })
      )
    };
  });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=1',
    rpc
  );
  await user.click(await screen.findByRole('button', { name: en.PracticeGenerateFromPages }));
  const dialog = within(await screen.findByRole('dialog', { name: en.PracticeGenerate }));

  await dialog.findByRole('switch', { name: 'Chapter 1' });
  await user.click(dialog.getByRole('button', { name: en.PracticeClearSources }));
  await user.click(dialog.getByRole('button', { name: `Select all: ${en.SourcePage}` }));

  expect(dialog.getByText('20 of 20 selected')).toBeVisible();
  expect(dialog.getByRole('switch', { name: 'Chapter 20' })).toBeChecked();
  expect(dialog.getByRole('switch', { name: 'Chapter 21' })).not.toBeChecked();

  await user.click(dialog.getByRole('button', { name: `Select none: ${en.SourcePage}` }));
  expect(dialog.getByText('0 of 20 selected')).toBeVisible();
});
