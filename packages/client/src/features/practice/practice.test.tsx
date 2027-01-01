import { catalogs } from '@study/localization';
import {
  StudyError,
  materialIdSchema,
  reviewedCardSchema,
  dueCardSchema,
  quizAttemptCompletedSchema,
  quizAttemptInProgressSchema,
  materialDetailSchema,
  materialVersionDetailSchema,
  defaultQuizSettings
} from '@study/server/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { vi } from 'vite-plus/test';

import type * as MaterialFixturesModule from '#client/features/material-library/test/support.tsx';
import { rpcHandlersTransport } from '#client/lib/api/testing.tsx';
import type { StudyClient } from '#client/lib/api/testing.tsx';
import type { ClientTestContext } from '#client/test/scenarios.tsx';
import { test } from '#client/test/scenarios.tsx';

let materialFixtures: typeof MaterialFixturesModule;

const en = catalogs.english;

const question = {
  id: 4n,
  position: 0n,
  kind: 'single_choice',
  prompt: 'Which number is prime?',
  answer: null,
  choices: [
    { id: 5n, position: 0n, text: 'Two' },
    { id: 6n, position: 1n, text: 'Four' }
  ]
};

const initial = quizAttemptInProgressSchema.parse({
  id: 70n,
  versionId: 102n,
  materialId: 41n,
  startedAt: 1n,
  status: 'in_progress',
  questions: [question]
});

const answered = quizAttemptInProgressSchema.parse({
  ...initial,
  questions: [{ ...question, answer: { type: 'choice', choiceIds: [5n] } }]
});

const completed = quizAttemptCompletedSchema.parse({
  ...answered,
  status: 'completed',
  finishedAt: 2n,
  scoring: { complete: true, gradedCount: 1, questionCount: 1, earned: 1, score: 1 },
  questions: [
    {
      ...answered.questions[0],
      explanation: 'Two has exactly two divisors.',
      score: 1,
      feedback: null,
      grading: 'graded',
      choices: [
        { ...question.choices[0], isCorrect: true },
        { ...question.choices[1], isCorrect: false }
      ]
    }
  ]
});

function practiceRpc(
  { vi }: Pick<ClientTestContext, 'vi'>,
  kind: 'quiz' | 'flashcards' = 'quiz',
  scoped = false
) {
  const rpc = materialFixtures.materialRpc({ vi });
  const content =
    kind === 'quiz'
      ? {
          kind,
          questions: [
            {
              ...question,
              explanation: 'Two has exactly two divisors.',
              choices: [
                { ...question.choices[0], isCorrect: true },
                { ...question.choices[1], isCorrect: false }
              ]
            }
          ]
        }
      : {
          kind,
          cards: [
            {
              cardId: 11n,
              front: 'What is a prime number?',
              back: 'A whole number with exactly two divisors.'
            },
            { cardId: 12n, front: 'Name the smallest prime.', back: 'Two.' }
          ]
        };
  const version = materialVersionDetailSchema.parse({
    ...materialFixtures.learningVersion(102n),
    kind,
    content
  });
  const material = materialDetailSchema.parse({
    id: 41n,
    kind,
    title: 'Number theory',
    projectIds: scoped ? [1n] : [],
    created_at: 1n,
    updated_at: 1n,
    archived_at: null,
    version,
    latestPublishedVersion: version,
    latestDraftVersion: null
  });

  rpc['materials.get'].mockReturnValue(Promise.resolve(material));

  let persistedAttempt: typeof initial | typeof completed = initial;
  const handlers = {
    ...rpc,
    fixture: material,
    'settings.quizSettings': vi
      .fn<StudyClient['settings.quizSettings']>()
      .mockReturnValue(Promise.resolve(defaultQuizSettings)),
    'settings.saveQuizSettings': vi
      .fn<StudyClient['settings.saveQuizSettings']>()
      .mockImplementation(() => Promise.resolve({})),
    'materials.archive': vi
      .fn<StudyClient['materials.archive']>()
      .mockReturnValue(Promise.resolve({ ...material, archived_at: 2n })),
    'materials.unarchive': vi
      .fn<StudyClient['materials.unarchive']>()
      .mockReturnValue(Promise.resolve(material)),
    'learning.dueCards': vi
      .fn<StudyClient['learning.dueCards']>()
      .mockReturnValue(Promise.resolve({ items: [], nextCursor: null })),
    'learning.attempts': vi
      .fn<StudyClient['learning.attempts']>()
      .mockReturnValue(Promise.resolve({ items: [], nextCursor: null })),
    'learning.startQuiz': vi
      .fn<StudyClient['learning.startQuiz']>()
      .mockReturnValue(Promise.resolve(initial)),
    'learning.attempt': vi
      .fn<StudyClient['learning.attempt']>()
      .mockImplementation(() => Promise.resolve(persistedAttempt)),
    'learning.answerQuestion': vi
      .fn<StudyClient['learning.answerQuestion']>()
      .mockImplementation(async () => {
        persistedAttempt = answered;
        handlers['learning.attempt'].mockReturnValue(Promise.resolve(answered));

        return answered;
      }),
    'learning.finishQuiz': vi
      .fn<StudyClient['learning.finishQuiz']>()
      .mockImplementation(async () => {
        persistedAttempt = completed;
        handlers['learning.attempt'].mockReturnValue(Promise.resolve(completed));

        return completed;
      }),
    'learning.answerPracticeQuestion': vi
      .fn<StudyClient['learning.answerPracticeQuestion']>()
      .mockImplementation(async () => {
        persistedAttempt = answered;
        handlers['learning.attempt'].mockReturnValue(Promise.resolve(answered));

        return answered;
      }),
    'learning.reviewCard': vi.fn<StudyClient['learning.reviewCard']>()
  };

  return handlers;
}

test.beforeEach(async ({ moduleMocks }) => {
  moduleMocks.use(
    vi.doMock('#client/lib/ai-readiness.ts', () => ({ useAiReadiness: () => 'ready' }))
  );
  materialFixtures = await import('#client/features/material-library/test/support.tsx');
});

test('starts a quiz at its material path, saves an answer, and displays completed results', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const user = userEvent.setup();
  const { router } = materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41',
    rpc
  );

  const start = await screen.findByRole('button', { name: en.PracticeStartQuiz });

  await waitFor(() => expect(start).toBeEnabled());
  await user.click(start);
  await screen.findByRole('heading', { name: question.prompt });
  expect(router.state.location.pathname).toBe('/practice/41');
  expect(router.state.location.search.attempt).toBe('70');
  await user.click(screen.getByRole('radio', { name: /Two/ }));
  await user.click(screen.getByRole('button', { name: en.SubmitAnswer }));
  await user.click(await screen.findByRole('button', { name: en.PracticeNextQuestion }));
  await user.click(await screen.findByRole('button', { name: en.PracticeFinishQuiz }));
  expect(await screen.findByText('100%')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: question.prompt })).toBeInTheDocument();
  // A correct answer needs no explanation on the results page.
  expect(screen.queryByText('Two has exactly two divisors.')).toBeNull();
  expect(rpc['learning.answerQuestion']).toHaveBeenCalledExactlyOnceWith({
    attemptId: initial.id,
    questionId: question.id,
    answer: { type: 'choice', choiceIds: [5n] }
  });
});

test('rejects a foreign attempt without exposing its questions', async ({ expect }) => {
  const rpc = practiceRpc({ vi });

  rpc['learning.attempt'].mockReturnValue(
    Promise.resolve({ ...initial, materialId: materialIdSchema.parse(99n) })
  );
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  expect(await within(await screen.findByRole('main')).findByRole('alert')).toHaveTextContent(
    en.ReaderUnavailable
  );
  expect(screen.queryByText(question.prompt)).not.toBeInTheDocument();
  expect(rpc['learning.startQuiz']).not.toHaveBeenCalled();
});

test('keeps a failed card rating on the revealed card and leaves successful ratings to the scheduler', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi }, 'flashcards');
  const review = reviewedCardSchema.parse({
    snapshot: {
      version_id: 102n,
      material_id: 41n,
      card_id: 11n,
      position: 0n,
      front: 'Prime',
      back: 'Two divisors'
    },
    schedule: {
      card_id: 11n,
      due: 100n,
      last_review: 1n,
      elapsed_days: 0n,
      scheduled_days: 1n,
      learning_steps: 0n,
      state: 'learning',
      stability: 1,
      difficulty: 1,
      reps: 1n,
      lapses: 0n
    },
    review: {
      id: 1n,
      card_id: 11n,
      version_id: 102n,
      reviewed_at: 1n,
      rating: 'again',
      elapsed_days: 0
    }
  });

  rpc['learning.reviewCard']
    .mockRejectedValueOnce(new StudyError('transient', 'temporarily unavailable'))
    .mockReturnValue(Promise.resolve(review));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/flashcards/41', rpc);

  expect(await screen.findByText('What is a prime number?')).toBeInTheDocument();
  expect(screen.queryByText('A whole number with exactly two divisors.')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: en.ShowAnswer }));
  await user.click(screen.getByRole('button', { name: en.RateAgain }));
  expect(await screen.findByRole('alert')).toHaveTextContent(en.PracticeActionError);
  expect(screen.getByText('A whole number with exactly two divisors.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: en.RateAgain }));
  await screen.findByText('Name the smallest prime.');
  await user.click(screen.getByRole('button', { name: en.ShowAnswer }));
  await user.click(screen.getByRole('button', { name: en.RateGood }));
  expect(await screen.findByText(en.PracticeReviewComplete)).toBeInTheDocument();
  await waitFor(() =>
    expect(rpc['learning.reviewCard']).toHaveBeenLastCalledWith({
      versionId: initial.versionId,
      cardId: 12n,
      rating: 'good'
    })
  );
});

test('the practice surface menu reveals and rates the shown card without revealing quiz answers', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi }, 'flashcards');

  rpc['learning.reviewCard'].mockReturnValue(new Promise(() => {}));
  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/flashcards/41', rpc);
  const user = userEvent.setup();
  const front = await screen.findByText('What is a prime number?');

  fireEvent.contextMenu(front);
  expect(await screen.findByRole('menuitem', { name: en.PracticeViewMaterial })).toHaveAttribute(
    'href',
    '/materials/41'
  );
  expect(screen.queryByRole('menuitem', { name: en.PracticeRateCard })).toBeNull();
  fireEvent.click(screen.getByRole('menuitem', { name: en.ShowAnswer }));
  expect(await screen.findByText('A whole number with exactly two divisors.')).toBeInTheDocument();

  fireEvent.contextMenu(front);
  expect(screen.queryByRole('menuitem', { name: en.ShowAnswer })).toBeNull();
  await user.click(await screen.findByRole('menuitem', { name: en.PracticeRateCard }));
  fireEvent.click(await screen.findByRole('menuitem', { name: en.RateGood }));
  await waitFor(() =>
    expect(rpc['learning.reviewCard']).toHaveBeenCalledWith({
      versionId: initial.versionId,
      cardId: 11n,
      rating: 'good'
    })
  );
  cleanup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41',
    practiceRpc({ vi })
  );
  fireEvent.contextMenu(await screen.findByText(question.prompt));
  expect(await screen.findByRole('menuitem', { name: en.PracticeAttempts })).toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: en.ShowAnswer })).toBeNull();
  expect(screen.queryByText('Two has exactly two divisors.')).not.toBeInTheDocument();
});

test('resumes a saved attempt directly without creating another', async ({ expect }) => {
  const rpc = practiceRpc({ vi });

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  expect(await screen.findByRole('heading', { name: question.prompt })).toBeInTheDocument();
  expect(rpc['learning.startQuiz']).not.toHaveBeenCalled();
});

test('rejects a flashcard material opened through a quiz path', async ({ expect }) => {
  const rpc = practiceRpc({ vi }, 'flashcards');

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/practice/41', rpc);

  expect(await within(await screen.findByRole('main')).findByRole('alert')).toHaveTextContent(
    en.PracticeUnavailable
  );
  expect(screen.queryByText('What is a prime number?')).not.toBeInTheDocument();
});

test('answers a generated practice attempt through its owning slot', async ({ expect }) => {
  const rpc = practiceRpc({ vi });
  const slotId = '123e4567-e89b-42d3-a456-426614174000';

  rpc['learning.attempt'].mockReturnValue(Promise.resolve({ ...initial, practiceSlotId: slotId }));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  await user.click(await screen.findByRole('radio', { name: /Two/ }));
  await user.click(screen.getByRole('button', { name: en.SubmitAnswer }));
  await user.click(await screen.findByRole('button', { name: en.PracticeNextQuestion }));
  await screen.findByRole('button', { name: en.PracticeFinishQuiz });
  expect(rpc['learning.answerPracticeQuestion']).toHaveBeenCalledExactlyOnceWith({
    slotId,
    answer: { type: 'choice', choiceIds: [5n] }
  });
  expect(rpc['learning.answerQuestion']).not.toHaveBeenCalled();
});

test('opens the immutable version used by a saved quiz attempt', async ({ expect }) => {
  const rpc = practiceRpc({ vi });

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  await userEvent.setup().click(await screen.findByRole('button', { name: en.PracticeActions }));
  await waitFor(() =>
    expect(screen.getByRole('link', { name: en.PracticeViewMaterial })).toHaveAttribute(
      'href',
      '/materials/41?version=102'
    )
  );
});

test('reviews only cards returned by the persisted due-card queue', async ({ expect }) => {
  const rpc = practiceRpc({ vi }, 'flashcards', true);
  const card = dueCardSchema.parse({
    snapshot: {
      version_id: 102n,
      material_id: 41n,
      card_id: 12n,
      position: 1n,
      front: 'Name the smallest prime.',
      back: 'Two.'
    },
    schedule: null,
    due: 0n
  });

  rpc['learning.dueCards'].mockReturnValue(Promise.resolve({ items: [card], nextCursor: null }));
  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/flashcards/41', rpc);

  expect(await screen.findByText('Name the smallest prime.')).toBeInTheDocument();
  expect(screen.queryByText('What is a prime number?')).not.toBeInTheDocument();
  expect(rpc['learning.dueCards']).toHaveBeenCalledExactlyOnceWith({
    projectId: 1n,
    limit: 100,
    cursor: undefined
  });
});

test('shows that no review is due instead of replaying already scheduled cards', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi }, 'flashcards', true);

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/flashcards/41', rpc);

  expect(await screen.findByText(en.PracticeNothingDue)).toBeInTheDocument();
  expect(screen.queryByText('What is a prime number?')).not.toBeInTheDocument();
});

test('uses the shared actions card and keeps the current answer when reviewing attempts', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });

  rpc['learning.attempts'].mockReturnValue(
    Promise.resolve({
      items: [
        {
          materialId: initial.materialId,
          attempt: {
            id: initial.id,
            version_id: initial.versionId,
            status: 'in_progress',
            started_at: initial.startedAt,
            finished_at: null
          }
        }
      ],
      nextCursor: null
    })
  );
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  await user.click(await screen.findByRole('radio', { name: /Two/ }));
  const toggle = screen.getByRole('button', { name: en.PracticeActions });

  await user.click(toggle);
  await user.click(screen.getByRole('button', { name: en.PracticeAttempts }));
  const dialog = await screen.findByRole('dialog', { name: en.PracticeAttempts });

  expect(await within(dialog).findByText(en.PracticeResumeHelp)).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: en.Close }));
  await waitFor(() =>
    expect(screen.queryByRole('dialog', { name: en.PracticeAttempts })).not.toBeInTheDocument()
  );
  expect(screen.getByRole('radio', { name: /Two/ })).toBeChecked();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: en.PracticeAttempts })).toHaveFocus()
  );
  expect(rpc['learning.startQuiz']).not.toHaveBeenCalled();
});

test('keeps the selected subject after archiving material shared by multiple subjects', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const material = materialDetailSchema.parse({
    ...rpc.fixture,
    projectIds: [1n, 2n]
  });

  rpc['materials.get'].mockReturnValue(Promise.resolve(material));
  rpc['materials.archive'].mockReturnValue(Promise.resolve({ ...material, archived_at: 2n }));
  const user = userEvent.setup();
  const { router } = materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?project=2',
    rpc
  );

  await user.click(await screen.findByRole('button', { name: en.PracticeActions }));
  await user.click(screen.getByRole('button', { name: en.PracticeArchivePractice }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/practice'));
  expect(router.state.location.search.project).toBe('2');
});

test('reviews saved answers and edits them before finishing in the same action footer', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });

  rpc['learning.attempt'].mockReturnValue(Promise.resolve(answered));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );
  await screen.findByRole('heading', { name: en.QuizReviewAnswers });
  const finish = screen.getByRole('button', { name: en.PracticeFinishQuiz });

  expect(finish.parentElement).toHaveClass('study-practice-stage-footer');
  expect(screen.getByText('Two')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /Edit answer/ }));
  expect(await screen.findByRole('radio', { name: /Two/ })).toBeChecked();
  expect(screen.getByRole('button', { name: en.SubmitAnswer }).parentElement).toHaveClass(
    'study-practice-stage-footer'
  );
  await user.click(screen.getByRole('button', { name: en.QuizBackToReview }));
  await user.click(screen.getByRole('button', { name: en.PracticeFinishQuiz }));
  await screen.findByText('100%');
  expect(screen.getByRole('link', { name: en.PracticeTryAgain }).parentElement).toHaveClass(
    'study-practice-stage-footer'
  );
  expect(rpc['learning.startQuiz']).not.toHaveBeenCalled();
});

test('keeps preferences in Settings and shows exact practice sources without Archived', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const version = materialVersionDetailSchema.parse({
    ...rpc.fixture.latestPublishedVersion,
    inputs: [
      { kind: 'page', versionId: 8n },
      { kind: 'source', sourceId: 7n, revision: 1n, snapshotId: 9n }
    ]
  });

  rpc['materials.version'].mockReturnValue(Promise.resolve(version));
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/practice/41', rpc);
  await screen.findByRole('button', { name: en.PracticeStartQuiz });
  expect(screen.queryByRole('combobox', { name: en.QuizQuestionCount })).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: en.PracticeActions }));
  expect(await screen.findByText(en.PracticeEvidence)).toBeInTheDocument();
  expect(
    await within(screen.getByRole('complementary', { name: en.PracticeActions })).findByRole(
      'link',
      { name: 'Material 41' }
    )
  ).toHaveAttribute('href', '/practice/study-notes/41?pageVersion=8');
  expect(
    within(screen.getByRole('complementary', { name: en.PracticeActions })).queryByRole('button', {
      name: en.PracticeArchived
    })
  ).not.toBeInTheDocument();
  expect(rpc['pages.version']).toHaveBeenCalledWith({ id: 8n });
  expect(rpc['sources.get']).toHaveBeenCalledWith({ id: 7n });
  expect(
    within(screen.getByRole('complementary', { name: en.PracticeActions }))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'))
  ).toContain('/sources/7?sourceRevision=1&sourceSnapshot=9');
});

test('explicitly replays the full flashcard deck when no scheduled review is due', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi }, 'flashcards', true);
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute({ render, rpcHandlersTransport, vi }, '/flashcards/41', rpc);
  await screen.findByText(en.PracticeNothingDue);
  await user.click(screen.getByRole('button', { name: en.PracticeReplayFlashcards }));
  expect(await screen.findByText('What is a prime number?')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: new RegExp(en.ShowAnswer) }));
  expect(screen.getByText('A whole number with exactly two divisors.')).toBeInTheDocument();
  expect(rpc['learning.reviewCard']).not.toHaveBeenCalled();
});

test('reviews text answers as labeled read-only content and keeps multiline feedback separate', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const learnerAnswer = 'La membrana regola gli scambi.\nMantiene condizioni adatte alla cellula.';
  const referenceAnswer =
    'La membrana è selettivamente permeabile.\nControlla il passaggio delle sostanze.';
  const result = quizAttemptCompletedSchema.parse({
    ...completed,
    questions: [
      {
        id: 7n,
        position: 0n,
        kind: 'open',
        prompt: 'Spiega la funzione della membrana.',
        answer: { type: 'open', answer: learnerAnswer },
        referenceAnswer,
        explanation:
          'La permeabilità selettiva mantiene l’omeostasi.\nLe proteine regolano il trasporto.',
        feedback: 'Hai descritto la funzione.\nPrecisa il ruolo della permeabilità selettiva.',
        score: 0.5,
        grading: 'graded'
      }
    ]
  });

  rpc['learning.attempt'].mockReturnValue(Promise.resolve(result));
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );

  const review = await screen.findByRole('region', { name: en.PracticeResults });
  const definitions = within(review).getAllByRole('definition');

  expect(
    within(review)
      .getAllByRole('term')
      .map((term) => term.textContent)
  ).toEqual([en.YourAnswer, en.RightAnswer]);
  expect(definitions[0]).toHaveTextContent(learnerAnswer.replace('\n', ' '));
  expect(definitions[1]).toHaveTextContent(referenceAnswer.replace('\n', ' '));
  expect(within(review).queryByRole('textbox')).toBeNull();
  expect(within(review).getByText(en.VerdictPartly)).toBeInTheDocument();
  expect(
    within(review).getByText(
      'Hai descritto la funzione. Precisa il ruolo della permeabilità selettiva.'
    )
  ).toBeInTheDocument();
  expect(rpc['learning.answerQuestion']).not.toHaveBeenCalled();
});

const ungradedAnswer = {
  id: 7n,
  position: 0n,
  kind: 'open',
  prompt: 'Explain transport.',
  answer: { type: 'open', answer: 'It moves substances.' },
  referenceAnswer: 'Transport moves substances.',
  explanation: 'Transport moves substances.',
  feedback: null,
  score: null,
  grading: 'ungraded'
};

test.for([
  {
    state: 'a pause for a lost connection',
    grading: { configurationWaitReason: 'auth' },
    text: en.NoteWaitAuth,
    label: en.PracticeGradingPaused,
    settings: true
  },
  {
    state: 'a refused connection',
    grading: { failureKind: 'auth' },
    text: `${en.PracticeGradingFailed} ${en.AiFailureAuth} ${en.PracticeGradingRetake}`,
    label: en.PracticeNotGraded,
    settings: true
  },
  {
    state: 'a reached limit',
    grading: { failureKind: 'rate_limited' },
    text: `${en.PracticeGradingFailed} ${en.PracticeGradingRateLimited} ${en.PracticeGradingRetake}`,
    label: en.PracticeNotGraded,
    settings: true
  },
  {
    state: 'an unreachable provider',
    grading: { failureKind: 'transient' },
    text: `${en.PracticeGradingFailed} ${en.PracticeGradingTransient} ${en.PracticeGradingRetake}`,
    label: en.PracticeNotGraded,
    settings: false
  },
  {
    state: 'a refused request',
    grading: { failureKind: 'invalid_input' },
    text: `${en.PracticeGradingFailed} ${en.PracticeGradingRetake}`,
    label: en.PracticeNotGraded,
    settings: false
  }
])('the results explain $state', async ({ grading, text, label, settings }, { expect }) => {
  const rpc = practiceRpc({ vi });

  rpc['learning.attempt'].mockReturnValue(
    Promise.resolve(
      quizAttemptCompletedSchema.parse({
        ...completed,
        scoring: { complete: false, gradedCount: 0, questionCount: 1, earned: 0, score: null },
        questions: [{ ...ungradedAnswer, ...grading }]
      })
    )
  );
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );
  const review = await screen.findByRole('region', { name: en.PracticeResults });

  expect(within(review).getByText(text)).toBeInTheDocument();
  expect(within(within(review).getByRole('listitem')).getByText(label)).toBeInTheDocument();
  expect(
    within(review).queryAllByRole('button', { name: new RegExp(en.AiReadinessOpenSettings) })
  ).toHaveLength(settings ? 1 : 0);
});

test('distinguishes pending grading from unanswered text across the listed results', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const result = quizAttemptCompletedSchema.parse({
    ...completed,
    scoring: { complete: false, gradedCount: 0, questionCount: 2, earned: 0, score: null },
    questions: [
      {
        id: 7n,
        position: 0n,
        kind: 'fill_blank',
        prompt: 'Proteins are assembled by ____.',
        answer: { type: 'open', answer: 'ribosomes' },
        referenceAnswer: 'ribosomes',
        explanation: 'Ribosomes assemble proteins.',
        feedback: null,
        score: null,
        grading: 'ungraded'
      },
      {
        id: 8n,
        position: 1n,
        kind: 'open',
        prompt: 'Explain transport.',
        answer: null,
        referenceAnswer: null,
        explanation: 'Transport moves substances.',
        feedback: null,
        score: null,
        grading: 'unanswered'
      }
    ]
  });

  rpc['learning.attempt'].mockReturnValue(Promise.resolve(result));
  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );
  const review = await screen.findByRole('region', { name: en.PracticeResults });
  const [graded, unanswered] = within(review).getAllByRole('listitem');

  expect(within(graded!).getByRole('definition')).toHaveTextContent('ribosomes');
  expect(within(graded!).getByText(en.PracticeUngraded)).toBeInTheDocument();
  expect(within(review).queryByText('100%')).toBeNull();
  expect(within(review).getByText(en.PracticeScorePending)).toBeInTheDocument();
  expect(within(unanswered!).getByRole('definition')).toHaveTextContent(en.PracticeUnanswered);
  expect(within(review).queryByRole('button', { name: en.PracticeNextQuestion })).toBeNull();
});

for (const [score, verdict] of [
  [1, 'VerdictCorrect'],
  [0, 'VerdictIncorrect'],
  [0.5, 'VerdictPartly'],
  [null, 'PracticeUngraded']
] as const)
  test(`immediate feedback pauses for the ${verdict} verdict before the final review`, async ({
    expect
  }) => {
    const rpc = practiceRpc({ vi });
    const user = userEvent.setup();
    const active = { ...initial, feedbackTiming: 'immediate' as const };
    const saved = {
      ...active,
      questions: answered.questions,
      results: [
        {
          ...completed.questions[0]!,
          score,
          feedback: 'Saved feedback',
          grading: score === null ? ('ungraded' as const) : ('graded' as const)
        }
      ]
    };

    rpc['learning.attempt'].mockReturnValue(Promise.resolve(active));
    rpc['learning.answerQuestion'].mockImplementation(async () => {
      rpc['learning.attempt'].mockReturnValue(Promise.resolve(saved));

      return saved;
    });
    materialFixtures.mountLibraryRoute(
      { render, rpcHandlersTransport, vi },
      '/practice/41?attempt=70',
      rpc
    );
    await user.click(await screen.findByRole('radio', { name: /Two/ }));
    await user.click(screen.getByRole('button', { name: en.SubmitAnswer }));
    expect(await screen.findByText(en[verdict], { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Saved feedback')).toBeInTheDocument();
    expect(screen.getByText('Two has exactly two divisors.')).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /Right answer/ })).toBeDisabled();
    expect(screen.queryByRole('button', { name: en.PracticeFinishQuiz })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: en.PracticeNextQuestion }));
    await waitFor(() =>
      expect(screen.getByRole('button', { name: en.PracticeFinishQuiz })).toBeEnabled()
    );
  });

test('uses the committed answer receipt while the live attempt snapshot is delayed', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const saved = quizAttemptInProgressSchema.parse({
    ...answered,
    feedbackTiming: 'immediate',
    results: completed.questions
  });
  let hold = false;
  let release!: (value: typeof saved) => void;
  const snapshot = new Promise<typeof saved>((resolve) => {
    release = resolve;
  });

  rpc['learning.attempt'].mockImplementation(() =>
    hold ? snapshot : Promise.resolve({ ...initial, feedbackTiming: 'immediate' })
  );
  rpc['learning.answerQuestion'].mockImplementation(async () => {
    hold = true;

    return saved;
  });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );
  await user.click(await screen.findByRole('radio', { name: /Two/ }));
  await user.click(screen.getByRole('button', { name: en.SubmitAnswer }));

  try {
    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent(en.VerdictCorrect);
    await user.click(screen.getByRole('button', { name: en.PracticeNextQuestion }));
    expect(await screen.findByRole('button', { name: en.PracticeFinishQuiz })).toBeEnabled();
  } finally {
    release(saved);
  }
});

test('hands a committed pending answer back to live grading when the query catches up', async ({
  expect
}) => {
  const rpc = practiceRpc({ vi });
  const textQuestion = {
    id: question.id,
    position: 0n,
    kind: 'open',
    prompt: 'Explain prime numbers.',
    answer: null
  };
  const before = quizAttemptInProgressSchema.parse({
    ...initial,
    feedbackTiming: 'immediate',
    questions: [textQuestion]
  });
  const saved = quizAttemptInProgressSchema.parse({
    ...before,
    questions: [{ ...textQuestion, answer: { type: 'open', answer: 'They are even.' } }],
    results: [
      {
        ...textQuestion,
        answer: { type: 'open', answer: 'They are even.' },
        referenceAnswer: 'They have exactly two divisors.',
        explanation: 'A prime has two divisors.',
        score: null,
        feedback: null,
        grading: 'ungraded',
        configurationWaitReason: 'auth'
      }
    ]
  });
  const graded = quizAttemptInProgressSchema.parse({
    ...saved,
    results: [
      {
        ...saved.results![0],
        score: 0,
        feedback: 'Live grading corrected the answer.',
        grading: 'graded',
        configurationWaitReason: undefined
      }
    ]
  });
  let hold = false;
  let release!: (value: typeof graded) => void;
  const snapshot = new Promise<typeof graded>((resolve) => {
    release = resolve;
  });

  rpc['learning.attempt'].mockImplementation(() => (hold ? snapshot : Promise.resolve(before)));
  rpc['learning.answerQuestion'].mockImplementation(async () => {
    hold = true;

    return saved;
  });
  const user = userEvent.setup();

  materialFixtures.mountLibraryRoute(
    { render, rpcHandlersTransport, vi },
    '/practice/41?attempt=70',
    rpc
  );
  await user.type(await screen.findByRole('textbox', { name: en.YourAnswer }), 'They are even.');
  await user.click(screen.getByRole('button', { name: en.SubmitAnswer }));

  try {
    expect(
      await screen.findByText(en.PracticeGradingPaused, { selector: '[role=status]', exact: true })
    ).toBeInTheDocument();
    expect(screen.getByText(en.NoteWaitAuth)).toBeInTheDocument();
  } finally {
    release(graded);
  }

  expect(await screen.findByText('Live grading corrected the answer.')).toBeInTheDocument();
  expect(screen.queryByText(en.NoteWaitAuth)).toBeNull();
  expect(
    screen.getByText(en.VerdictIncorrect, { selector: '[role=status]', exact: true })
  ).toBeInTheDocument();
});
