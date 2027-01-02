import { catalogs } from '@study/localization';
import {
  defaultQuizSettings,
  gradeInputSchema,
  gradeOutputSchema,
  Language,
  StudyError
} from '@study/server/api';
import type { ErrorKind } from '@study/server/api';

import { biology, traceQuestion } from './fixtures/biology.ts';
import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

type Copy = (typeof catalogs)['english' | 'italian'];

test.use({ aiEnabled: true });

type Context = Pick<BrowserFixtures, 'page' | 'rpc' | 'app' | 'study' | 'ai' | 'expect'>;

const title = 'Membrane transport';

const input = { prompt: `Title: ${title}\nStudent instruction (data): ` };

const outputs = {
  quiz: {
    title,
    content: {
      kind: 'quiz' as const,
      questions: [
        {
          kind: 'open' as const,
          prompt: 'What moves water across a membrane?',
          referenceAnswer: 'Osmosis.',
          explanation: 'Water follows the gradient. [1]'
        }
      ]
    }
  },
  flashcards: {
    kind: 'flashcards' as const,
    cards: [{ front: 'What moves water across a membrane?', back: 'Osmosis. [1]' }]
  }
};

const failedTitle = {
  quiz: copy.PracticeGenerationFailedQuiz,
  flashcards: copy.PracticeGenerationFailedFlashcards
};

/** A retryable failure is attempted once and then retried twice before it stands. */
const durableRetries = 2;

const failure = (kind: ErrorKind) => new StudyError(kind, 'The provider did not answer');

/** Requests practice whose draft fails for good with `kind`, and opens its page. */
async function failedGeneration(
  context: Context,
  material: keyof typeof outputs,
  kind: 'auth' | 'model_unavailable' | 'not_enough' | 'rate_limited' | 'transient'
) {
  const { page, rpc, app, study, expect } = context;
  const agent = study.agents[material];
  const retries = kind === 'rate_limited' || kind === 'transient' ? durableRetries : 0;

  await study.notes.connect();
  const { project, inputs } = await biology(rpc);
  const draft = study.failGeneration(agent, { input, error: failure(kind), retries });
  const request = await study.request({
    title,
    projectId: project.id,
    kind: material,
    inputs,
    autoTitle: material === 'quiz'
  });

  await draft.called;

  if (retries) {
    const [run] = (await study.executions(request.id)).items;

    await app.clock.finishRetries({ id: run!.id });
  }

  await expect.poll(async () => (await study.snapshot(request.id)).errorKind).toBe(kind);
  const route = `/projects/${project.id}/practice/generations/${request.id}`;

  await page.goto(route);
  const main = page.getByRole('main');
  const button = (name: string) => main.getByRole('button', { name, exact: true });

  return {
    route,
    main,
    heading: main.getByRole('heading', { name: failedTitle[material] }),
    settings: button(copy.AiReadinessOpenSettings),
    retry: button(copy.PracticeGenerationRetryAction),
    dismiss: button(copy.PracticeGenerationDismiss),
    /** Repeats the request with a model that answers, which publishes the practice. */
    async recover() {
      study.generate<typeof agent>(agent, { input, output: outputs[material] as never });
      await button(copy.PracticeGenerationRetryAction).click();
      await expect
        .poll(async () => (await study.snapshot(request.id)).resultVersionId)
        .not.toBeNull();
      await expect(page).not.toHaveURL(new RegExp(request.id));
    }
  };
}

/** The failed request's row in the sidebar, a drawer on handheld devices, with its menu and its details. */
function failedRow({ page, expect }: Pick<Context, 'page' | 'expect'>, status: string) {
  const row = page.getByRole('status', { name: status });
  const details = page.getByRole('dialog', { name: copy.AgentActivityDetails });

  return {
    row,
    details,
    menuSettings: page.getByRole('menuitem', { name: copy.AiReadinessOpenSettings }),
    settings: details.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true }),
    async openMenu() {
      const sidebar = page.getByRole('main').getByRole('button', { name: copy.ToggleSidebar });

      if (await sidebar.isVisible()) await sidebar.click();

      await expect(row).toBeVisible();
      await row.click({ button: 'right' });
    },
    async openDetails() {
      await page.getByRole('menuitem', { name: copy.AgentActivityDetails }).click();
      await expect(details).toBeVisible();
      await expect(details).not.toHaveAttribute('data-starting-style');
    },
    async closeDetails() {
      await details.press('Escape');
      await expect(details).toBeHidden();
    }
  };
}

test('Practice AI generation setup failure', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'flashcards',
    'auth'
  );
  const capture = async () => {
    await expectScreenshot('setup-failed', {
      ready: async () => {
        await expect(failed.heading).toBeVisible();
        await expect(failed.main.getByText(copy.AiFailureAuth)).toBeVisible();
      }
    });
  };
  const row = failedRow({ page, expect }, copy.SidebarAiSettings);
  const captureDetails = async () => {
    await expectScreenshot('setup-details', {
      ready: () => expect(row.details.getByText(copy.AiFailureAuth)).toBeVisible()
    });
  };

  await aiSettings.inThemes(capture);
  await aiSettings.visit(failed.settings);
  const captureMenu = async () => {
    await expectScreenshot('setup-menu', { ready: () => expect(row.menuSettings).toBeVisible() });
  };

  await row.openMenu();
  await aiSettings.inThemes(captureMenu);
  await aiSettings.visit(row.menuSettings);
  await row.openMenu();
  await row.openDetails();
  await aiSettings.inThemes(captureDetails);
  await aiSettings.visit(row.settings);
  await row.closeDetails();
  await aiSettings.onHandhelds(async () => {
    await page.reload();
    await capture();
    await aiSettings.visit(failed.settings);
    await row.openMenu();
    await captureMenu();
    await row.openDetails();
    await captureDetails();
    await row.closeDetails();
  });
  await study.settings({ language: Language.ITALIAN });
  await page.reload();
  await expectScreenshot('setup-failed', {
    ready: () => expect(failed.main.getByText(catalogs.italian.AiFailureAuth)).toBeVisible()
  });
  await study.settings({ language: Language.ENGLISH });
  await page.reload();
  await aiSettings.reconnect();
  await failed.recover();
});

test('Practice AI generation model unavailable', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'quiz',
    'model_unavailable'
  );
  const capture = async () => {
    await expectScreenshot('model-unavailable', {
      ready: async () => {
        await expect(failed.heading).toBeVisible();
        await expect(failed.main.getByText(copy.AiFailureModelUnavailable)).toBeVisible();
      }
    });
  };

  await aiSettings.inThemes(capture);
  await aiSettings.visit(failed.settings);
  await aiSettings.onHandhelds(capture);
  await failed.recover();
});

test('Practice AI generation rate limited', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'quiz',
    'rate_limited'
  );
  const capture = async () => {
    await expectScreenshot('rate-limited', {
      ready: async () => {
        await expect(failed.heading).toBeVisible();
        await expect(failed.main.getByText(copy.AiFailureRateLimited)).toBeVisible();
      }
    });
  };
  const row = failedRow({ page, expect }, copy.PracticeGenerationFailedStatus);
  const captureDetails = async () => {
    await expectScreenshot('rate-limited-details', {
      ready: () => expect(row.details.getByText(copy.AiFailureRateLimited)).toBeVisible()
    });
  };

  await aiSettings.inThemes(capture);
  await aiSettings.visit(failed.settings);
  const captureMenu = async () => {
    await expectScreenshot('rate-limited-menu', {
      ready: () => expect(row.menuSettings).toBeVisible()
    });
  };

  await row.openMenu();
  await aiSettings.inThemes(captureMenu);
  await aiSettings.visit(row.menuSettings);
  await row.openMenu();
  await row.openDetails();
  await aiSettings.inThemes(captureDetails);
  await aiSettings.visit(row.settings);
  await row.closeDetails();
  await aiSettings.onHandhelds(async () => {
    await page.reload();
    await capture();
    await row.openMenu();
    await captureMenu();
    await row.openDetails();
    await captureDetails();
    await row.closeDetails();
  });
  await page.reload();
  await failed.recover();
});

test('Practice AI generation retry refused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'flashcards',
    'transient'
  );
  const captureUnanswered = async () => {
    await expectScreenshot('no-answer', {
      ready: async () => {
        await expect(failed.main.getByText(copy.AiFailureTransient)).toBeVisible();
        await expect(failed.retry).toBeEnabled();
        await expect(failed.settings).toHaveCount(0);
      }
    });
  };
  const captureRefused = async () => {
    await expectScreenshot('retry-refused', {
      ready: async () => {
        await expect(failed.main.getByText(copy.PracticeGenerationRetryRefused)).toBeVisible();
        await expect(failed.main.getByText(copy.AiFailureAuth)).toBeVisible();
        await expect(failed.settings).toBeVisible();
      }
    });
  };

  await aiSettings.inThemes(captureUnanswered);
  await rpc.client.auth.signOut({});
  await failed.retry.click();
  await aiSettings.inThemes(captureRefused);
  await aiSettings.visit(failed.settings);
  await aiSettings.onHandhelds(async () => {
    await captureRefused();
    // Completing the setup withdraws the refusal and leaves the original failure to retry.
    await aiSettings.reconnect();
    await captureUnanswered();
    await rpc.client.auth.signOut({});
    await failed.retry.click();
  });
  await aiSettings.reconnect();
  await failed.recover();
});

test('Practice AI generation retry unconfirmed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  liveReads,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'flashcards',
    'transient'
  );
  const row = failedRow({ page, expect }, copy.PracticeGenerationFailedStatus);
  const status = (name: string) => page.getByRole('status', { name });
  const retryRequest = liveReads.fail('materials.retryMaterialGeneration', 'transient');
  const captureRetry = async () => {
    await expectScreenshot('retry-unconfirmed', {
      ready: async () => {
        await expect(failed.main.getByText(copy.PracticeGenerationRetryError)).toBeVisible();
        await expect(failed.retry).toBeEnabled();
        await expect(failed.dismiss).toBeEnabled();
      }
    });
  };
  const captureRetryDetails = async () => {
    await expectScreenshot('retry-unconfirmed-details', {
      ready: () =>
        expect(
          row.details.getByText(copy.PracticeGenerationRetryError, { exact: true })
        ).toBeVisible()
    });
  };
  const captureDismissal = async () => {
    await expectScreenshot('dismiss-failed', {
      ready: async () => {
        await expect(failed.main.getByText(copy.PracticeGenerationDismissError)).toBeVisible();
        await expect(failed.retry).toBeEnabled();
        await expect(failed.dismiss).toBeEnabled();
      }
    });
  };
  const captureDismissalDetails = async () => {
    await expectScreenshot('dismiss-failed-details', {
      ready: () =>
        expect(
          row.details.getByText(copy.PracticeGenerationDismissError, { exact: true })
        ).toBeVisible()
    });
  };
  /** Repeats `action` from the sidebar, whose row then names what failed. */
  const failFromSidebar = async (action: string, name: string, capture: () => Promise<void>) => {
    await expect(failed.heading).toBeVisible();
    await row.openMenu();
    await row.openDetails();
    await row.details.getByRole('button', { name: action, exact: true }).click();
    await capture();
    await row.closeDetails();
    await expect(status(name)).toBeVisible();
    await page.reload();
  };

  await failed.retry.click();
  await aiSettings.inThemes(captureRetry);
  await page.reload();
  await failFromSidebar(
    copy.PracticeGenerationRetryAction,
    copy.PracticeGenerationRetryStatus,
    () => aiSettings.inThemes(captureRetryDetails)
  );
  const dismissRequest = liveReads.fail('materials.cancelMaterialGeneration', 'transient');

  await failed.dismiss.click();
  await aiSettings.inThemes(captureDismissal);
  await page.reload();
  await failFromSidebar(copy.PracticeGenerationDismiss, copy.PracticeGenerationDismissStatus, () =>
    aiSettings.inThemes(captureDismissalDetails)
  );

  await aiSettings.onHandhelds(async () => {
    await page.reload();
    await failed.retry.click();
    await captureRetry();
    await page.reload();
    await failFromSidebar(
      copy.PracticeGenerationRetryAction,
      copy.PracticeGenerationRetryStatus,
      captureRetryDetails
    );
    await failed.dismiss.click();
    await captureDismissal();
    await page.reload();
    await failFromSidebar(
      copy.PracticeGenerationDismiss,
      copy.PracticeGenerationDismissStatus,
      captureDismissalDetails
    );
  });
  retryRequest.restore();
  dismissRequest.restore();
  await failed.recover();
});

test('Practice AI generation not enough', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const failed = await failedGeneration(
    { page, rpc, app, study, ai, expect },
    'quiz',
    'not_enough'
  );
  const row = failedRow({ page, expect }, copy.PracticeGenerationFailedStatus);
  const again = failed.main.getByRole('button', { name: copy.PracticeGenerate, exact: true });
  const capture = async (words: Copy = copy) => {
    await expectScreenshot('not-enough', {
      ready: async () => {
        await expect(
          failed.main.getByText(words.PracticeGenerationFailureNotEnough, { exact: true })
        ).toBeVisible();
        await expect(failed.settings).toHaveCount(0);
      }
    });
  };
  const captureDetails = async () => {
    await expectScreenshot('not-enough-details', {
      ready: () =>
        expect(
          row.details.getByText(copy.PracticeGenerationFailureNotEnough, { exact: true })
        ).toBeVisible()
    });
  };

  await aiSettings.inThemes(capture);
  await row.openMenu();
  await row.openDetails();
  await aiSettings.inThemes(captureDetails);
  await row.closeDetails();
  await aiSettings.onHandhelds(async () => {
    await page.reload();
    await capture();
    await row.openMenu();
    await row.openDetails();
    await captureDetails();
    await row.closeDetails();
  });
  await study.settings({ language: Language.ITALIAN });
  await page.reload();
  await capture(catalogs.italian);
  await study.settings({ language: Language.ENGLISH });
  await page.reload();
  await again.click();
  await expect(page.getByRole('dialog', { name: copy.PracticeGenerate })).toBeVisible();
});

/** The quiz preferences that `quizPrompt` states. */
const quizPreferences = {
  ...defaultQuizSettings,
  questionCount: 2,
  choiceCount: 3,
  questionKind: 'open',
  difficulty: 'balanced'
} as const;

const quizPrompt = `Title: ${copy.SidebarQuiz}\nStudent instruction (data): \nQuiz requirements: produce exactly 2 questions. Question kind: only open questions. Every choice question must contain exactly 3 answer options. Difficulty: balanced (a balance of recall, understanding and application).`;

/** The launch dialog of the subject page that is open. */
async function launchDialog({ page }: Pick<Context, 'page'>) {
  await page
    .getByRole('main')
    .getByRole('button', { name: copy.PracticeGenerate, exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: copy.PracticeGenerate });

  return {
    dialog,
    start: dialog.getByRole('button', { name: copy.PracticeGenerateStart, exact: true }),
    settings: dialog.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true }),
    kind: (name: string) => dialog.getByRole('radio', { name, exact: true })
  };
}

test('Practice AI quiz request refused', async ({
  page,
  rpc,
  study,
  liveReads,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  await study.quizPreferences(quizPreferences);
  await study.notes.connect();
  const { project } = await biology(rpc);
  const request = liveReads.fail('materials.requestMaterialGeneration', 'model_unavailable');

  await page.goto(`/projects/${project.id}/practice`);
  const { dialog, start, settings, kind } = await launchDialog({ page });
  const capture = async () => {
    await expectScreenshot('quiz-refused', {
      ready: async () => {
        await expect(dialog.getByText(copy.QuizGenerateError)).toBeVisible();
        await expect(dialog.getByText(copy.AiFailureModelUnavailable)).toBeVisible();
        await expect(start).toBeEnabled();
      }
    });
  };

  await kind(copy.SidebarQuiz).click();
  await start.click();
  await aiSettings.inThemes(capture);
  await aiSettings.visit(settings);
  await aiSettings.onHandhelds(capture);

  request.restore();
  const [question] = outputs.quiz.content.questions;

  study.generate(study.agents.quiz, {
    input: { prompt: quizPrompt },
    output: {
      title,
      content: {
        kind: 'quiz',
        questions: [question!, { ...question!, prompt: 'What does osmosis move?' }]
      }
    }
  });
  await start.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(copy.QuizGenerateReady)).toBeVisible();
});

test('Practice AI study notes request refused', async ({
  page,
  study,
  liveReads,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const { project, note, page: seeded } = await study.seed();
  const instruction = 'Organize the observations for revision.';
  const request = liveReads.fail('pages.generateStudyNotes', 'rate_limited');

  await page.goto(`/projects/${project.id}/practice`);
  const { dialog, start, settings, kind } = await launchDialog({ page });
  const capture = async () => {
    await expectScreenshot('study-notes-refused', {
      ready: async () => {
        await expect(dialog.getByText(copy.PracticeStudyNotesError)).toBeVisible();
        await expect(dialog.getByText(copy.AiFailureRateLimited)).toBeVisible();
        await expect(start).toBeEnabled();
      }
    });
  };

  await kind(copy.PracticeStudyNotes).click();
  await dialog.getByRole('switch', { name: seeded.title, exact: true }).click();
  await dialog.getByRole('switch', { name: note.title }).click();
  await dialog.getByText(copy.PracticeCustomize, { exact: true }).click();
  await dialog.getByRole('textbox', { name: copy.PracticeStudyNotesCustomTitle }).fill(title);
  await dialog.getByRole('textbox', { name: copy.PracticeGeneratePrompt }).fill(instruction);
  await dialog.getByText(copy.PracticeCustomize, { exact: true }).click();
  await start.click();
  await aiSettings.inThemes(capture);
  await aiSettings.visit(settings);
  await aiSettings.onHandhelds(capture);

  request.restore();
  const transform = await study.notes.studyNotes(note.id, project.id, title, instruction);
  const written = transform.next({
    blocks: [
      {
        type: 'paragraph',
        inlines: [{ type: 'text', text: 'DNA is copied before mitosis.', marks: [] }]
      }
    ],
    notes: [
      {
        kind: 'limit',
        explanation: 'Captured notes only; no factual verification.',
        blockOrdinals: []
      }
    ]
  });

  await start.click();
  await written.called;
  written.release();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link', { name: copy.PracticeOpenStudyNotes })).toBeVisible();
});

test('Practice AI generation failure toast', async ({
  page,
  rpc,
  study,
  expect,
  expectScreenshot,
  setDevice,
  aiSettings
}) => {
  await study.quizPreferences(quizPreferences);
  await study.notes.connect();
  const { project } = await biology(rpc);

  await page.goto(`/projects/${project.id}/practice`);
  const dialog = page.getByRole('dialog', { name: copy.PracticeGenerate });
  const toast = page
    .getByRole('dialog')
    .filter({ hasText: copy.PracticeGenerationFailedQuiz })
    .filter({ hasText: copy.AiFailureConfig });
  const settings = toast.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true });
  const fail = async () => {
    const draft = study.failGeneration(study.agents.quiz, {
      input: { prompt: quizPrompt },
      error: failure('config'),
      hold: true
    });

    await page
      .getByRole('main')
      .getByRole('button', { name: copy.PracticeGenerate, exact: true })
      .click();
    await dialog.getByRole('radio', { name: copy.SidebarQuiz, exact: true }).click();
    await dialog.getByRole('button', { name: copy.PracticeGenerateStart, exact: true }).click();
    await draft.called;
    await expect(dialog).toBeHidden();
    draft.release();
    await expect(toast).toBeVisible();
    // A notification under the pointer stays until the pointer leaves it.
    await toast.hover();
  };
  const capture = async () => {
    await expectScreenshot('failure-toast', { ready: () => expect(settings).toBeVisible() });
  };

  await fail();
  await aiSettings.inThemes(capture);
  await aiSettings.visit(settings);

  for (const device of ['tablet', 'phone'] as const) {
    await setDevice(device);
    await page.reload();
    await fail();
    await capture();
  }
});

test('Practice AI creation without a provider', async ({
  page,
  rpc,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const { project } = await biology(rpc);

  await page.goto(`/projects/${project.id}/practice`);
  await page
    .getByRole('main')
    .getByRole('button', { name: copy.PracticeGenerate, exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: copy.PracticeGenerate });
  const start = dialog.getByRole('button', { name: copy.PracticeGenerateStart, exact: true });
  const notice = dialog.getByText(copy.AiReadinessSetup);
  const capture = async () => {
    await dialog.getByRole('radio', { name: copy.SidebarQuiz, exact: true }).click();
    await expectScreenshot('quiz-blocked', {
      ready: async () => {
        await expect(notice).toBeVisible();
        await expect(start).toBeDisabled();
      }
    });
    await dialog.getByRole('radio', { name: copy.Flashcards, exact: true }).click();
    await expectScreenshot('flashcards-blocked', {
      ready: async () => {
        await expect(notice).toBeVisible();
        await expect(start).toBeDisabled();
      }
    });
  };

  await aiSettings.inThemes(capture);
  await aiSettings.visit(dialog.getByRole('button', { name: copy.AiReadinessOpenSettings }));
  await expect(dialog).toBeVisible();
  await aiSettings.onHandhelds(capture);
  await aiSettings.reconnect();
  await expect(notice).toBeHidden();
  await expect(start).toBeEnabled();
});

const grader = {
  id: 'learning.grade',
  input: gradeInputSchema,
  output: gradeOutputSchema,
  mode: 'object'
} as const;

const written = 'Glucose is split into two pyruvate, then each enters the mitochondrion.';

const graded = {
  input: {
    prompt: JSON.stringify({
      question: traceQuestion.prompt,
      reference: traceQuestion.referenceAnswer,
      answer: written
    })
  }
};

/** Opens a quiz of one written question, graded as soon as its answer is submitted. */
async function writtenQuestion({ page, rpc, study, expect }: Context) {
  await study.notes.connect();
  const { project, inputs } = await biology(rpc);

  await rpc.client.settings.saveQuizSettings({
    ...defaultQuizSettings,
    feedbackTiming: 'immediate'
  });
  const quiz = await rpc.client.materials.create({
    projectId: project.id,
    title: 'Glycolysis',
    inputs,
    content: { kind: 'quiz', questions: [traceQuestion] }
  });

  await page.goto(`/projects/${project.id}/practice/${quiz.id}`);
  const main = page.getByRole('main');
  const answer = main.getByRole('textbox', { name: copy.YourAnswer });
  const again = main.getByRole('link', { name: copy.PracticeTryAgain, exact: true });

  const start = async () => {
    await page.getByRole('button', { name: copy.PracticeStartQuiz, exact: true }).click();
    await answer.fill(written);
    await expect(answer).toHaveValue(written);
  };

  await start();

  return {
    main,
    answer,
    start,
    /** Leaves the answered question for the results of the quiz. */
    async finish() {
      await main.getByRole('button', { name: copy.PracticeNextQuestion, exact: true }).click();
      await main.getByRole('button', { name: copy.PracticeFinishQuiz, exact: true }).click();
      await expect(again).toBeVisible();
    },
    submit: main.getByRole('button', { name: copy.SubmitAnswer, exact: true }),
    again,
    settings: main.getByRole('button', { name: copy.AiReadinessOpenSettings }),
    /** The run that grades the only answer. */
    grading: async () =>
      (await rpc.client.workflows.executions({ workflows: ['learning.quiz-grading'], limit: 1 }))
        .items[0]
  };
}

test('Practice AI grading paused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const quiz = await writtenQuestion({ page, rpc, app, study, ai, expect });

  const submit = async () => {
    // A setup failure is checked again at once, before the run waits for a new configuration.
    ai.failNext(grader, { ...graded, error: failure('auth') });
    ai.failNext(grader, { ...graded, error: failure('auth') });
    await quiz.submit.click();
  };
  const captureAnswer = async () => {
    await expectScreenshot('answer-paused', {
      ready: async () => {
        await expect(quiz.main.getByText(copy.NoteWaitAuth, { exact: true })).toBeVisible();
        await expect(quiz.settings).toHaveCount(1);
      }
    });
  };
  /** Opening Settings refreshes the model list, a settings change that grading resumes on. */
  const opensSettings = async () => {
    const attempt = ai.failNext(grader, { ...graded, error: failure('auth') });

    await aiSettings.visit(quiz.settings);
    await attempt.called;
  };

  await submit();
  await aiSettings.inThemes(captureAnswer);
  await opensSettings();
  await quiz.finish();
  const captureAuth = async () => {
    await expectScreenshot('results-paused-auth', {
      ready: () => expect(quiz.main.getByText(copy.NoteWaitAuth, { exact: true })).toBeVisible()
    });
  };
  const captureConfig = async () => {
    await expectScreenshot('results-paused-config', {
      ready: () => expect(quiz.main.getByText(copy.NoteWaitConfig, { exact: true })).toBeVisible()
    });
  };
  const captureModel = async () => {
    await expectScreenshot('results-paused-model', {
      ready: () => expect(quiz.main.getByText(copy.NoteWaitModel, { exact: true })).toBeVisible()
    });
  };
  /** Reconnecting resumes grading, which then meets the next setup problem. */
  const pauseAgain = async (reason: 'auth' | 'config' | 'model_unavailable') => {
    const attempt = ai.failNext(grader, { ...graded, error: failure(reason) });

    await aiSettings.reconnect();
    await attempt.called;
  };

  const resume = async () => {
    ai.next(grader, {
      ...graded,
      output: { verdict: 'correct', feedback: 'You named both steps.' }
    });
    await aiSettings.reconnect();
    await expect(quiz.main.getByText('You named both steps.')).toBeVisible();
    await expect(quiz.settings).toHaveCount(0);
  };

  await aiSettings.inThemes(captureAuth);
  await pauseAgain('config');
  await aiSettings.inThemes(captureConfig);
  await pauseAgain('model_unavailable');
  await aiSettings.inThemes(captureModel);
  await resume();

  await aiSettings.onHandhelds(async () => {
    await quiz.again.click();
    await quiz.start();
    await submit();
    await captureAnswer();
    await quiz.finish();
    await captureAuth();
    await pauseAgain('config');
    await captureConfig();
    await pauseAgain('model_unavailable');
    await captureModel();
    await opensSettings();
    await resume();
  });
});

/** Submits the written answer and lets its grading give up with `kind`. */
async function failedGrading(
  context: Context,
  kind: 'invalid_input' | 'rate_limited' | 'transient',
  text: string
) {
  const { app, ai } = context;
  const quiz = await writtenQuestion(context);
  const retries = kind === 'invalid_input' ? 0 : durableRetries;
  const submit = async () => {
    const [first] = Array.from({ length: retries + 1 }, () =>
      ai.failNext(grader, { ...graded, error: failure(kind) })
    );

    await quiz.submit.click();
    await first!.called;

    if (retries) await app.clock.finishRetries({ id: (await quiz.grading())!.id });
  };

  await submit();

  return {
    ...quiz,
    /** Takes the quiz again, as the notice advises, and meets the same failure. */
    async retake() {
      await quiz.again.click();
      await quiz.start();
      await submit();
    },
    notice: quiz.main.getByText(`${text} ${copy.PracticeGradingRetake}`, { exact: true })
  };
}

test('Practice AI grading failed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const quiz = await failedGrading(
    { page, rpc, app, study, ai, expect },
    'invalid_input',
    copy.PracticeGradingFailed
  );
  const captureResults = async () => {
    await expectScreenshot('results-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(0);
      }
    });
  };

  const captureAnswer = async () => {
    await expectScreenshot('answer-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(0);
      }
    });
  };

  await aiSettings.inThemes(captureAnswer);
  await quiz.finish();
  await aiSettings.inThemes(captureResults);
  await aiSettings.onHandhelds(async () => {
    await captureResults();
    await quiz.retake();
    await captureAnswer();
    await quiz.finish();
  });
});

test('Practice AI grading rate limited', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const quiz = await failedGrading(
    { page, rpc, app, study, ai, expect },
    'rate_limited',
    `${copy.PracticeGradingFailed} ${copy.PracticeGradingRateLimited}`
  );
  const captureResults = async () => {
    await expectScreenshot('results-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(1);
      }
    });
  };

  const captureAnswer = async () => {
    await expectScreenshot('answer-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(1);
      }
    });
  };

  await aiSettings.inThemes(captureAnswer);
  await aiSettings.visit(quiz.settings);
  await quiz.finish();
  await aiSettings.inThemes(captureResults);

  const attempts = page.getByRole('dialog', { name: copy.PracticeAttempts, exact: true });
  const attemptsAction = page.getByRole('button', { name: copy.PracticeAttempts, exact: true });
  // The quiz actions open in a card on the tablet, which their button closes, and a sheet on the phone.
  const showDetails = page.getByRole('button', { name: copy.PracticeActions, exact: true });
  const closeDetails = page
    .getByRole('dialog', { name: copy.PracticeDetails, exact: true })
    .getByRole('button', { name: copy.Close, exact: true })
    .or(showDetails);

  const captureAttempt = async () => {
    await expectScreenshot('attempt-not-graded', {
      ready: async () => {
        await expect(attempts).not.toHaveAttribute('data-starting-style');
        await expect(attempts.getByText(copy.PracticeGradingRateLimited)).toBeVisible();
      }
    });
  };
  const closeAttempts = async () => {
    await attempts.press('Escape');
    await expect(attempts).toBeHidden();
  };

  await attemptsAction.click();
  await aiSettings.inThemes(captureAttempt);
  await aiSettings.visit(attempts.getByRole('button', { name: copy.AiReadinessOpenSettings }));
  await closeAttempts();
  await aiSettings.onHandhelds(async () => {
    await captureResults();
    await showDetails.click();
    await attemptsAction.click();
    await captureAttempt();
    await closeAttempts();
    await closeDetails.click();
    await expect(attemptsAction).toBeHidden();
    await quiz.retake();
    await captureAnswer();
    await quiz.finish();
  });
  await aiSettings.visit(quiz.settings);
});

test('Practice AI grading unanswered', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const quiz = await failedGrading(
    { page, rpc, app, study, ai, expect },
    'transient',
    `${copy.PracticeGradingFailed} ${copy.PracticeGradingTransient}`
  );
  const captureResults = async () => {
    await expectScreenshot('results-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(0);
      }
    });
  };

  const captureAnswer = async () => {
    await expectScreenshot('answer-not-graded', {
      ready: async () => {
        await expect(quiz.notice).toBeVisible();
        await expect(quiz.settings).toHaveCount(0);
      }
    });
  };

  await aiSettings.inThemes(captureAnswer);
  await quiz.finish();
  await aiSettings.inThemes(captureResults);
  await aiSettings.onHandhelds(async () => {
    await captureResults();
    await quiz.retake();
    await captureAnswer();
    await quiz.finish();
  });
});

test('Practice AI written answer without a provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const quiz = await writtenQuestion({ page, rpc, app, study, ai, expect });
  const capture = async () => {
    await expectScreenshot('answer-blocked', {
      ready: async () => {
        await expect(quiz.main.getByText(copy.AiReadinessSetup)).toBeVisible();
        await expect(quiz.submit).toBeDisabled();
      }
    });
  };

  await expect(quiz.submit).toBeEnabled();
  await rpc.client.auth.signOut({});
  await aiSettings.inThemes(capture);
  await aiSettings.visit(quiz.settings);
  await aiSettings.onHandhelds(capture);
  await aiSettings.reconnect();
  await expect(quiz.submit).toBeEnabled();
  await expect(quiz.answer).toHaveValue(written);
});
