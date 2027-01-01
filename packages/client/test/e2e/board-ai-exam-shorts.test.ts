import { catalogs } from '@study/localization';
import { StudyError } from '@study/server/api';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

const italian = catalogs.italian;

test.use({ aiEnabled: true, narratorEnabled: true });

type Context<K extends keyof BrowserFixtures> = Pick<BrowserFixtures, K>;

type Copy = typeof copy | typeof italian;

type Cause = 'auth' | 'rate_limited' | 'transient';

const refusal = (kind: Cause) => new StudyError(kind, 'The provider did not answer');

const either = (
  key:
    | 'Retry'
    | 'PracticeGenerate'
    | 'PracticeGenerateStart'
    | 'ShortsCreate'
    | 'WrittenExamStart'
    | 'WrittenExam'
    | 'StudyChatMessage'
    | 'PracticeStudyNotesActivity'
) => new RegExp(`^(${copy[key]}|${italian[key]})$`);

/** Lets the newest durable run of `workflow` end, using up its retries if it has any. */
async function settle({ rpc, app }: Context<'rpc' | 'app'>, workflow: string) {
  const [run] = (await rpc.client.workflows.executions({ workflows: [workflow], limit: 1 })).items;

  if (!run) throw new Error(`${workflow} has no execution`);

  await app.clock.finishRetries({ id: run.id });
}

/** A retryable failure is attempted once and then retried twice before it stands. */
const attempts = (kind: Cause) => (kind === 'auth' ? 1 : 3);

const concept = 'Cell division';

const question = 'Why is DNA copied before mitosis?';

const reply = 'So that each daughter cell receives a complete set of chromosomes.';

const followUp = 'What would happen without that copy?';

/** The exam dialog with its topic typed in, and what the professor is asked from there. */
async function prepareExam(
  { page, study, ai, expect }: Context<'page' | 'study' | 'ai' | 'expect'>,
  before?: () => Promise<unknown>
) {
  const fixture = await study.seed();
  const evidence = [{ name: fixture.page.title, preview: study.lecture }];
  const opening = { step: { kind: 'start' as const, topic: concept }, evidence };
  const answering = {
    step: { kind: 'answer' as const, concept, history: [{ question, answer: reply }] },
    evidence
  };

  await before?.();
  await page.goto(`/projects/${fixture.project.id}/practice`);
  await page.getByRole('button', { name: copy.PracticeGenerate, exact: true }).first().click();
  const setup = page.getByRole('dialog', { name: copy.PracticeGenerate });
  /** The dialog in either language; its name follows the interface. */
  const dialog = page.getByRole('dialog', { name: either('PracticeGenerate') });

  const kind = setup.getByRole('radio', { name: copy.WrittenExam, exact: true });

  await kind.click();
  await setup.getByRole('textbox', { name: copy.WrittenExamTopic }).fill(concept);
  // Until the selected card gives up its end padding its description takes one more line, and the
  // topic sits lower.
  await expect(kind).toHaveCSS('padding-inline-end', '12px');

  return {
    dialog,
    topic: dialog
      .getByRole('textbox', { name: copy.WrittenExamTopic })
      .or(dialog.getByRole('textbox', { name: italian.WrittenExamTopic })),
    start: dialog.getByRole('button', { name: either('WrittenExamStart') }),
    refuseStart: (kind: Cause) =>
      ai.failNext(study.agents.writtenExam, { input: opening, error: refusal(kind) }),
    allowStart: () =>
      ai.next(study.agents.writtenExam, {
        input: opening,
        output: { next: { kind: 'opening', concept, question } }
      }),
    refuseReply: (kind: Cause) =>
      ai.failNext(study.agents.writtenExam, { input: answering, error: refusal(kind) }),
    allowReply: () =>
      ai.next(study.agents.writtenExam, {
        input: answering,
        output: { next: { kind: 'question', question: followUp, reply: 'Exactly.' } }
      })
  };
}

/** The professor's first question with an answer typed but not sent. */
async function answerExam(context: Context<'page' | 'study' | 'ai' | 'expect'>) {
  const { page, expect } = context;
  const prepared = await prepareExam(context);

  prepared.allowStart();
  await prepared.start.click();
  const exam = page.getByRole('region', {
    name: either('WrittenExam')
  });
  const answer = exam.getByRole('textbox', {
    name: either('StudyChatMessage')
  });

  await expect(exam.getByText(question)).toBeVisible();
  await answer.fill(reply);

  return { ...prepared, exam, answer };
}

test('Exam setup waits for an AI provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const exam = await prepareExam(context, () => rpc.client.auth.signOut({}));

  await expect(exam.start).toBeDisabled();
  await aiSettings.visit(aiSettings.action(exam.dialog));
  await expect(exam.topic).toHaveValue(concept);
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('exam-setup-blocked', {
        reveal: exam.topic,
        ready: async () => {
          await expect(exam.dialog.getByText(words.AiReadinessSetup)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await aiSettings.visit(aiSettings.action(exam.dialog));

  await aiSettings.reconnect();
  await expect(aiSettings.action(exam.dialog)).toHaveCount(0);
  await expect(exam.topic).toHaveValue(concept);
  exam.allowStart();
  await exam.start.click();
  await expect(page.getByRole('region', { name: copy.WrittenExam })).toContainText(question);
});

test('Exam setup cannot read the AI settings', async ({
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
  const context = { page, rpc, app, study, ai, expect };
  const reads = liveReads.fail('auth.status');
  const exam = await prepareExam(context);

  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('exam-setup-unavailable', {
        reveal: exam.topic,
        ready: async () => {
          await expect(exam.dialog.getByText(words.AiReadinessUnavailable)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await expect(exam.start).toBeDisabled();
  await expect(aiSettings.action(exam.dialog)).toHaveCount(0);
  const retry = exam.dialog.getByRole('button', { name: copy.Retry, exact: true });

  // Going back to English reads the settings again: once restored, that read would recover alone.
  await expect(retry).toBeEnabled();
  reads.restore();
  await retry.click();
  await expect(exam.start).toBeEnabled();
  await expect(exam.topic).toHaveValue(concept);
});

test('Exam start says why it was refused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const exam = await prepareExam(context);
  const refuse = async (kind: Cause) => {
    exam.refuseStart(kind);
    await exam.start.click();
  };

  await aiSettings.everywhere(
    async (words) => {
      await refuse('auth');
      await expectScreenshot('exam-start-auth', {
        ready: async () => {
          await expect(exam.dialog.getByText(words.WrittenExamStartError)).toBeVisible();
          await expect(exam.dialog.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(exam.dialog), words);

      await refuse('rate_limited');
      await expectScreenshot('exam-start-rate-limit', {
        ready: async () => {
          await expect(exam.dialog.getByText(words.WrittenExamStartError)).toBeVisible();
          await expect(exam.dialog.getByText(words.AiFailureRateLimited)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(exam.dialog), words);

      await refuse('transient');
      await expectScreenshot('exam-start-unanswered', {
        ready: async () => {
          await expect(exam.dialog.getByText(words.WrittenExamStartError)).toBeVisible();
          await expect(exam.dialog.getByText(words.AiFailureTransient)).toBeVisible();
        }
      });
      await expect(aiSettings.action(exam.dialog)).toHaveCount(0);
    },
    { italian: true }
  );
  await expect(exam.topic).toHaveValue(concept);
  await expect(exam.dialog.getByRole('button', { name: copy.Retry, exact: true })).toHaveCount(0);

  exam.allowStart();
  await exam.start.click();
  await expect(page.getByRole('region', { name: copy.WrittenExam })).toContainText(question);
});

test('Exam reply says why it was refused and keeps the answer', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { exam, answer, refuseReply, allowReply } = await answerExam(context);
  const retry = exam.getByRole('button', { name: either('Retry') });
  const refuse = async (kind: Cause) => {
    refuseReply(kind);
    await ((await retry.count()) ? retry.click() : answer.press('Enter'));
  };

  await aiSettings.everywhere(
    async (words) => {
      await refuse('auth');
      await expectScreenshot('exam-reply-auth', {
        ready: async () => {
          await expect(exam.getByText(words.WrittenExamTurnError)).toBeVisible();
          await expect(exam.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(exam), words);

      await refuse('rate_limited');
      await expectScreenshot('exam-reply-rate-limit', {
        ready: async () => {
          await expect(exam.getByText(words.WrittenExamTurnError)).toBeVisible();
          await expect(exam.getByText(words.AiFailureRateLimited)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(exam), words);

      await refuse('transient');
      await expectScreenshot('exam-reply-unanswered', {
        ready: async () => {
          await expect(exam.getByText(words.WrittenExamTurnError)).toBeVisible();
          await expect(exam.getByText(words.AiFailureTransient)).toBeVisible();
        }
      });
      await expect(aiSettings.action(exam)).toHaveCount(0);
    },
    { italian: true }
  );
  await expect(answer).toHaveValue(reply);

  allowReply();
  await retry.click();
  await expect(exam.getByText(followUp)).toBeVisible();
  await expect(answer).toHaveValue('');
});

test('Exam without its AI provider keeps the answer until it returns', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { exam, answer, allowReply } = await answerExam(context);
  const send = exam.getByRole('button', { name: copy.SendMessage });

  await expect(send).toBeEnabled();
  await rpc.client.auth.signOut({});
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('exam-blocked', {
        ready: async () => {
          await expect(exam.getByText(words.AiReadinessSetup)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await expect(send).toBeDisabled();
  await aiSettings.visit(aiSettings.action(exam));
  await expect(answer).toHaveValue(reply);

  await aiSettings.reconnect();
  await expect(aiSettings.action(exam)).toHaveCount(0);
  allowReply();
  await send.click();
  await expect(exam.getByText(followUp)).toBeVisible();
});

const topic = 'Why the sky turns red at sunset';

const planned = {
  title: 'Why sunsets are red',
  focus: 'Blue light scatters away on the long evening path through the air.',
  sequence: 'explain_concept' as const,
  pictures: []
};

const takeaway = (words: string) => [
  { scene: 'takeaway' as const, say: `${words}.`, takeaway: words, symbol: null }
];

const asked = (task: string) => ({
  prompt: `${JSON.stringify({ request: topic })}\n\nYour task:\n${task}`,
  pictures: []
});

const feedOf = ({ page }: Context<'page'>) =>
  page.getByRole('feed', { name: copy.Shorts, exact: true });

test('Making shorts waits for an AI provider', async ({
  page,
  rpc,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  await study.notes.connect();
  await rpc.client.auth.signOut({});
  const project = await rpc.client.projects.create({ name: 'Physics' });

  await page.goto(`/shorts?project=${project.id}`);
  await page.getByRole('button', { name: copy.ShortsCreate, exact: true }).first().click();
  const named = (words: Copy) => page.getByRole('dialog', { name: words.ShortsCreate });
  const dialog = named(copy);
  const start = dialog.getByRole('button', { name: copy.PracticeGenerateStart });

  await dialog.getByRole('textbox', { name: copy.ShortsTopic }).fill(topic);
  await expect(start).toBeDisabled();
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('shorts-setup-blocked', {
        ready: async () => {
          await expect(named(words).getByText(words.AiReadinessSetup)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await aiSettings.visit(aiSettings.action(dialog));
  await expect(dialog.getByRole('textbox', { name: copy.ShortsTopic })).toHaveValue(topic);

  await aiSettings.reconnect();
  const plan = ai.failNext(study.agents.shortsPlan, {
    input: asked(study.shortTasks.plan({}, [], [])),
    error: refusal('auth')
  });

  await start.click();
  await plan.called;
});

/**
 * A subject with one drawn short and nothing to read, where its feed goes on by asking for more.
 * Moving to another device lays the feed out again from that short.
 */
async function watchShort({ page, rpc, expect }: Context<'page' | 'rpc' | 'expect'>) {
  const project = await rpc.client.projects.create({ name: 'Physics' });

  await rpc.client.shorts.compose({
    projectId: project.id,
    title: planned.title,
    style: 'notebook',
    scenes: takeaway(planned.title)
  });
  await expect
    .poll(
      async () => (await rpc.client.shorts.list({ limit: 1 })).items.map(({ status }) => status),
      {
        timeout: 60_000
      }
    )
    .toEqual(['ready']);
  await page.goto(`/shorts?project=${project.id}`);
  await page.getByRole('button', { name: copy.ShortsNext, exact: true }).click();
}

/** Only the slide in view has controls that can be reached. */
async function showEnd({ page, expect }: Context<'page' | 'expect'>, text: string) {
  const title = page.getByRole('main').getByText(text);

  await title.scrollIntoViewIfNeeded();
  await expect(title).toBeInViewport({ ratio: 1 });
}

test('The shorts feed pauses without an AI provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };

  await study.notes.connect();
  await rpc.client.auth.signOut({});
  await watchShort(context);
  const main = page.getByRole('main');

  await aiSettings.everywhere(
    async (words) => {
      await showEnd(context, words.ShortsPausedTitle);
      await expectScreenshot('shorts-feed-paused', {
        ready: async () => {
          await expect(main.getByText(words.AiReadinessSetup)).toBeInViewport({ ratio: 1 });
        }
      });
    },
    { italian: true }
  );
  await showEnd(context, copy.ShortsPausedTitle);
  await aiSettings.visit(aiSettings.action(main));

  // Asking resumes by itself: this subject has no text, which the feed can only learn by asking.
  await aiSettings.reconnect();
  await expect(main.getByText(copy.ShortsNothingToReadTitle)).toBeInViewport({ ratio: 1 });
  await expect(main.getByText(copy.ShortsPausedTitle)).toHaveCount(0);
});

test('The shorts feed cannot read the AI settings', async ({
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
  const context = { page, rpc, app, study, ai, expect };

  await study.notes.connect();
  const reads = liveReads.fail('auth.status');

  await watchShort(context);
  const main = page.getByRole('main');

  await aiSettings.everywhere(
    async (words) => {
      await showEnd(context, words.ShortsPausedTitle);
      await expectScreenshot('shorts-feed-unavailable', {
        ready: async () => {
          await expect(main.getByText(words.AiReadinessUnavailable)).toBeInViewport({ ratio: 1 });
        }
      });
    },
    { italian: true }
  );
  await showEnd(context, copy.ShortsPausedTitle);
  const retry = main.getByRole('button', { name: copy.Retry, exact: true });

  // Going back to English reads the settings again: once restored, that read would recover alone.
  await expect(retry).toBeEnabled();
  reads.restore();
  await retry.click();
  await expect(main.getByText(copy.ShortsNothingToReadTitle)).toBeInViewport({ ratio: 1 });
});

/** The feed of a subject whose shorts are asked for, and refused, one cause at a time. */
async function failShorts(context: Context<'page' | 'rpc' | 'app' | 'study' | 'ai'>) {
  const { page, rpc, study, ai } = context;
  const plan = asked(study.shortTasks.plan({}, [], []));

  await study.notes.connect();
  const project = await rpc.client.projects.create({ name: 'Physics' });
  const main = page.getByRole('main');
  const retry = main.getByRole('button', { name: either('Retry') });
  const request = () =>
    rpc.client.shorts.create({ projectId: project.id, topic, inputs: [], style: 'notebook' });

  await page.goto(`/shorts?project=${project.id}`);

  return {
    main,
    retry,
    plan,
    request,
    async refuse(kind: Cause) {
      const refused = Array.from({ length: attempts(kind) }, () =>
        ai.failNext(study.agents.shortsPlan, { input: plan, error: refusal(kind) })
      );

      await ((await retry.count()) ? retry.click() : request());
      await refused[0]!.called;
      await settle(context, 'shorts.generation');
    }
  };
}

test('Shorts say why they could not be written', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { main, retry, plan, refuse } = await failShorts(context);

  await aiSettings.everywhere(
    async (words) => {
      await refuse('auth');
      await expectScreenshot('shorts-auth', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(main), words);

      await refuse('rate_limited');
      await expectScreenshot('shorts-rate-limit', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.AiFailureRateLimited)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(main), words);

      await refuse('transient');
      await expectScreenshot('shorts-unanswered', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.AiFailureTransient)).toBeVisible();
        }
      });
      await expect(aiSettings.action(main)).toHaveCount(0);
    },
    { italian: true }
  );
  await expect(main.getByText(topic)).toBeVisible();

  ai.next(study.agents.shortsPlan, { input: plan, output: { topics: [planned] } });
  ai.next(study.agents.shortScript, {
    input: asked(study.shortTasks.script(planned, [], [])),
    output: { title: planned.title, scenes: takeaway(planned.title) }
  });
  await retry.click();
  await expect(feedOf(context).getByLabel(planned.title, { exact: true })).toBeVisible();
  expect(await rpc.client.shorts.requests()).toEqual([]);
});

const correction =
  'Correct every problem, and send back the whole script: the title and all of its scenes. Copy the scenes in goodScenes word for word.';

const sameAgain =
  'You sent exactly the same answer again, and it is still wrong. Do not repeat it: change every value that a problem names.';

test('Shorts without a usable script do not blame the AI provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { main, retry, plan, request } = await failShorts(context);
  const script = { title: planned.title, scenes: [] };
  const earlier = (instruction: string) => ({
    instruction,
    problems: ['the script has no scenes. Write 4 to 8 scenes.'],
    goodScenes: [],
    ...script
  });
  const write = (version?: ReturnType<typeof earlier>) =>
    ai.next(study.agents.shortScript, {
      input: asked(study.shortTasks.script(planned, [], [], version)),
      output: script
    });

  ai.next(study.agents.shortsPlan, { input: plan, output: { topics: [planned] } });
  write();
  write(earlier(correction));

  for (let round = 3; round <= 8; round += 1) write(earlier(`${sameAgain} ${correction}`));

  await request();
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('shorts-unusable', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.ShortsFailureInvalidInput)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await expect(aiSettings.action(main)).toHaveCount(0);
  await expect(retry).toBeEnabled();
});

test('Failed shorts wait for an AI provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { main, retry, refuse } = await failShorts(context);
  const discard = main.getByRole('button', { name: copy.ShortsDiscard, exact: true });

  await refuse('transient');
  await rpc.client.auth.signOut({});
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('shorts-blocked', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.AiReadinessSetup)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await expect(retry).toBeDisabled();
  await expect(discard).toBeEnabled();
  await aiSettings.visit(aiSettings.action(main));

  await aiSettings.reconnect();
  await expect(aiSettings.action(main)).toHaveCount(0);
  await expect(retry).toBeEnabled();

  await rpc.client.auth.signOut({});
  await expect(retry).toBeDisabled();
  await discard.click();
  await expect(main.getByText(copy.ShortsWritingFailed)).toHaveCount(0);
  expect(await rpc.client.shorts.requests()).toEqual([]);
});

test('A refused retry of shorts says that the connection ended', async ({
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
  const context = { page, rpc, app, study, ai, expect };
  const { main, retry, refuse } = await failShorts(context);

  await refuse('transient');
  const requests = liveReads.fail('shorts.retry', 'auth');

  await aiSettings.everywhere(
    async (words) => {
      await retry.click();
      await expectScreenshot('shorts-retry-refused', {
        ready: async () => {
          await expect(main.getByText(words.ShortsWritingFailed)).toBeVisible();
          await expect(main.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(main), words);
    },
    { italian: true }
  );

  requests.restore();
  await refuse('rate_limited');
  await expect(main.getByText(copy.AiFailureRateLimited)).toBeVisible();
  await expect(main.getByText(copy.AiFailureAuth)).toHaveCount(0);
});

test('The shorts feed says why more shorts were refused', async ({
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
  const context = { page, rpc, app, study, ai, expect };

  await study.notes.connect();
  const requests = liveReads.fail('shorts.more', 'auth');

  await watchShort(context);
  const main = page.getByRole('main');

  await aiSettings.everywhere(
    async (words) => {
      await showEnd(context, words.ShortsMoreError);
      await expectScreenshot('shorts-feed-refused', {
        ready: async () => {
          await expect(main.getByText(words.AiFailureAuth)).toBeInViewport({ ratio: 1 });
        }
      });
      await aiSettings.visit(aiSettings.action(main), words);
    },
    { italian: true }
  );

  requests.restore();
  await showEnd(context, copy.ShortsMoreError);
  await main.getByRole('button', { name: copy.Retry, exact: true }).click();
  await expect(main.getByText(copy.ShortsNothingToReadTitle)).toBeInViewport({ ratio: 1 });
});

test('Making shorts says why it was refused', async ({
  page,
  rpc,
  study,
  ai,
  liveReads,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  await study.notes.connect();
  const project = await rpc.client.projects.create({ name: 'Physics' });
  const requests = liveReads.fail('shorts.create', 'auth');

  await page.goto(`/shorts?project=${project.id}`);
  await page.getByRole('button', { name: copy.ShortsCreate, exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: either('ShortsCreate') });
  const start = dialog.getByRole('button', { name: either('PracticeGenerateStart') });

  await dialog.getByRole('textbox', { name: copy.ShortsTopic }).fill(topic);
  await aiSettings.everywhere(
    async (words) => {
      await start.click();
      await expectScreenshot('shorts-start-refused', {
        ready: async () => {
          await expect(dialog.getByText(words.ShortsStartError)).toBeVisible();
          await expect(dialog.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(dialog), words);
    },
    { italian: true }
  );
  await expect(dialog.getByRole('button', { name: copy.Retry, exact: true })).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: copy.ShortsTopic })).toHaveValue(topic);

  requests.restore();
  const plan = ai.failNext(study.agents.shortsPlan, {
    input: asked(study.shortTasks.plan({}, [], [])),
    error: refusal('auth')
  });

  await start.click();
  await plan.called;
  await expect(dialog).toHaveCount(0);
});

const mergeTitle = 'Cell division for the exam';

const instruction = 'Organize the observations for revision.';

/** The activity of a subject whose study notes are asked for, and refused, one cause at a time. */
async function mergeNotes(context: Context<'page' | 'rpc' | 'app' | 'study' | 'expect'>) {
  const { page, rpc, study, expect } = context;
  const { project, note } = await study.seed();
  const transform = await study.notes.studyNotes(note.id, project.id, mergeTitle, instruction);
  const evidence = await rpc.client.notes.captureStudyEvidence({
    noteId: note.id,
    projectId: project.id
  });
  const activity = page.getByRole('region', { name: either('PracticeStudyNotesActivity') });
  const retry = activity.getByRole('button', { name: either('Retry') });

  await page.goto(`/projects/${project.id}/practice/study-notes`);

  return {
    activity,
    retry,
    async refuse(kind: Cause) {
      const refused = Array.from({ length: attempts(kind) }, () => transform.fail(refusal(kind)));

      for (const attempt of refused) attempt.release();

      if (await retry.count()) await retry.click();
      else
        await rpc.client.pages.generateStudyNotes({
          projectId: project.id,
          inputs: [evidence],
          language: 'english',
          instruction,
          title: mergeTitle,
          key: crypto.randomUUID()
        });

      await refused[0]!.called;
      await settle(context, 'pages.transform');
    },
    /** Repeats the merge with a model that answers, which publishes the study notes. */
    async recover() {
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

      await retry.click();
      await written.called;
      written.release();
      await expect(activity.getByRole('link', { name: copy.PracticeOpenStudyNotes })).toBeVisible();
    }
  };
}

test('Study notes say why they could not be written', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { activity, refuse, recover } = await mergeNotes(context);

  await aiSettings.everywhere(
    async (words) => {
      await refuse('auth');
      await expectScreenshot('merge-auth', {
        ready: async () => {
          await expect(activity.getByText(words.AiFailureAuth)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(activity), words);

      await refuse('rate_limited');
      await expectScreenshot('merge-rate-limit', {
        ready: async () => {
          await expect(activity.getByText(words.AiFailureRateLimited)).toBeVisible();
        }
      });
      await aiSettings.visit(aiSettings.action(activity), words);

      await refuse('transient');
      await expectScreenshot('merge-unanswered', {
        ready: async () => {
          await expect(activity.getByText(words.AiFailureTransient)).toBeVisible();
        }
      });
      await expect(aiSettings.action(activity)).toHaveCount(0);
    },
    { italian: true }
  );
  await recover();
});

test('Failed study notes wait for an AI provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect };
  const { activity, retry, refuse, recover } = await mergeNotes(context);

  await refuse('transient');
  await rpc.client.auth.signOut({});
  await aiSettings.everywhere(
    async (words) => {
      await expectScreenshot('merge-blocked', {
        ready: async () => {
          await expect(activity.getByText(words.AiReadinessSetup)).toBeVisible();
        }
      });
    },
    { italian: true }
  );
  await expect(retry).toBeDisabled();
  await aiSettings.visit(aiSettings.action(activity));

  await aiSettings.reconnect();
  await expect(aiSettings.action(activity)).toHaveCount(0);
  await expect(retry).toBeEnabled();
  await recover();
});
