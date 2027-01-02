import { catalogs } from '@study/localization';
import {
  Language,
  replyInputSchema,
  replyOutputSchema,
  sourceIngestionWorkflow,
  StudyError
} from '@study/server/api';
import type { ErrorKind, NoteId } from '@study/server/api';
import type { Locator } from 'playwright';

import { test } from './harness/index.ts';
import type { BrowserFixtures } from './harness/index.ts';

const copy = catalogs.english;

test.use({ aiEnabled: true });

type Context = Pick<
  BrowserFixtures,
  'page' | 'rpc' | 'app' | 'study' | 'ai' | 'expect' | 'expectScreenshot'
>;

const replyWorkflow = 'notes.reply';

const question = 'How many chromatids does a metaphase chromosome have?';

const answer = 'Two, joined at the centromere.';

/** An answer publishes its question above it. */
const published = `**${copy.NoteQuestion}**\n\n${question}\n\n**${copy.NoteAnswer}**\n\n${answer}`;

const refused = (kind: ErrorKind) => new StudyError(kind, 'The provider refused');

/** The newest run of a workflow, once it started. */
async function newest({ rpc, expect }: Context, workflow: string) {
  const latest = async () =>
    (await rpc.client.workflows.executions({ workflows: [workflow], limit: 1 })).items[0];

  await expect.poll(async () => (await latest())?.id).toBeDefined();

  return (await latest())!;
}

type Attempt = { called: Promise<unknown> };

/** Runs every retry of a provider failure that the workflow does not give up on at once. */
async function exhaust(context: Context, workflow: string, attempts: readonly Attempt[]) {
  const { app, expect } = context;

  await attempts[0]!.called;
  const { id } = await newest(context, workflow);

  for (const attempt of attempts.slice(1)) {
    await expect.poll(() => app.clock.advanceToWake({ id })).toBe(true);
    await attempt.called;
  }

  return id;
}

/** Plans every call a workflow makes before it gives up; setup failures are not repeated. */
const attemptsOf = (kind: ErrorKind, attempts: number, plan: () => Attempt) =>
  Array.from({ length: kind === 'rate_limited' || kind === 'transient' ? attempts : 1 }, plan);

/** Plans the section title that every new text of an entry gets. */
const names = ({ ai, study }: Context, text: string) =>
  ai.next(study.agents.sectionTitle, {
    input: { prompt: JSON.stringify({ text }) },
    output: text.split(' ', 3).join(' ')
  });

/** Saves one note whose entries are classified while the provider works. */
async function addEntries(
  context: Context,
  title: string,
  entries: readonly { text: string; kind: 'note' | 'question' }[]
) {
  const { rpc, study, ai } = context;
  const note = await rpc.client.notes.createUntitledNote({});

  await study.notes.connect();
  await rpc.client.notes.rename({ id: note.id, title });

  for (const { text, kind } of entries) {
    const classified = ai.next(study.agents.question, { input: { text }, output: { kind } });
    const named = names(context, text);

    await rpc.client.notes.postMessage({ noteId: note.id, text });
    await Promise.all([classified.called, named.called]);
  }

  return note;
}

async function openEntry({ page }: Context, noteId: NoteId) {
  await page.goto(`/notes/${noteId}`);
  await page.getByRole('button', { name: copy.NoteActions, exact: true }).click();
  await page.getByRole('button', { name: copy.NoteHistory, exact: true }).click();
}

/** Presses an action of an entry; the phone keeps them behind a disclosure. */
async function pressAction(entry: Locator, name: string) {
  const disclosure = entry.getByRole('button', { name: copy.NoteItemActions, exact: true });

  await entry.hover();

  if (await disclosure.isVisible()) await disclosure.click();

  await entry.getByRole('button', { name, exact: true }).click();
}

test('Board AI note without a provider', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const entry = page.locator('[data-role="user"]');
  const dialog = page.getByRole('dialog', { name: copy.NoteSummarize });
  const menu = page.getByRole('menu');

  const note = await addEntries(context, 'Metaphase', [{ text: question, kind: 'question' }]);

  await rpc.client.auth.signOut({});
  await openEntry(context, note.id);
  await aiSettings.everywhere(async () => {
    await expectScreenshot('entry', {
      ready: () => expect(entry.getByText(copy.AiReadinessSetup, { exact: true })).toBeVisible()
    });
    await entry.getByText(question, { exact: true }).click({ button: 'right' });
    await expectScreenshot('menu', {
      ready: () =>
        expect(
          menu.getByRole('menuitem', { name: copy.NoteConvertText, exact: true })
        ).toBeVisible()
    });
    await menu.getByRole('menuitem', { name: copy.NoteSummarize, exact: true }).click();
    await expectScreenshot('summarize', {
      ready: () => expect(dialog.getByText(copy.AiReadinessSetup, { exact: true })).toBeVisible()
    });
    await dialog.getByRole('button', { name: copy.NoteCancel, exact: true }).click();
    await expect(dialog).toBeHidden();
  });
  await study.settings({ language: Language.ITALIAN });
  await expectScreenshot('entry', {
    ready: () =>
      expect(entry.getByText(catalogs.italian.AiReadinessSetup, { exact: true })).toBeVisible()
  });
  await study.settings({ language: Language.ENGLISH });

  const settings = entry.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true });

  await aiSettings.visit(settings);
  await aiSettings.reconnect();
  await expect(settings).toBeHidden();

  const answered = requests(context).answer();
  const named = names(context, published);

  await pressAction(entry, copy.NoteAnswerQuestion);
  await answered.called;
  await expect(page.getByText(answer)).toBeVisible();
  await named.called;
});

const copied = 'Spindle fibres attach\nto each centro-\nmere.';

const draft = 'Anaphase pulls the sister chromatids apart toward opposite poles.';

const reply = {
  id: replyWorkflow,
  input: replyInputSchema,
  output: replyOutputSchema
};

const converted = 'Spindle fibres attach to each centromere.';

const summary = 'Anaphase separates sister chromatids.';

const preferences = { detail: 'balanced' as const };

const said = (...texts: string[]) => texts.map((content) => ({ role: 'user' as const, content }));

/** Each kind of model work on a note entry, as the provider receives it. */
const requests = ({ ai, study: { agents } }: Context) => ({
  answer: (error?: StudyError) => {
    const input = {
      messages: said(question, `\nPreferences: ${JSON.stringify(preferences)}`)
    };

    return error ? ai.failNext(reply, { input, error }) : ai.next(reply, { input, output: answer });
  },
  convert: (error?: StudyError) => {
    const input = { text: copied };

    return error
      ? ai.failNext(agents.textConversion, { input, error })
      : ai.next(agents.textConversion, {
          input,
          output: converted
        });
  },
  summarize: (error?: StudyError) => {
    const input = {
      messages: said(question, copied, draft),
      origin: 'summarize' as const,
      instruction: null,
      preferences
    };

    return error
      ? ai.failNext(agents.rewrite, { input, error })
      : ai.next(agents.rewrite, { input, output: summary });
  }
});

const shownAs = {
  auth: copy.NoteWaitAuth,
  config: copy.NoteWaitConfig,
  model_unavailable: copy.NoteWaitModel,
  rate_limited: copy.AiFailureRateLimited,
  transient: copy.AiFailureTransient
} as const;

/** Starts one piece of work on each entry and runs it until the entry says why it stopped. */
async function startWork(
  context: Context,
  kinds: Record<'answer' | 'convert' | 'summarize', keyof typeof shownAs>
) {
  const { page, expect } = context;
  const request = requests(context);
  const entry = (text: string) => page.locator('[data-role="user"]').filter({ hasText: text });
  const act = (text: string, name: string) => pressAction(entry(text), name);
  const plan = (work: keyof typeof request) =>
    attemptsOf(kinds[work], 4, () => request[work](refused(kinds[work])));

  // The next action sits on a card that the explanation of this one pushes down.
  const stopped = async (text: string, work: keyof typeof kinds, attempts: readonly Attempt[]) => {
    await exhaust(context, replyWorkflow, attempts);
    await expect(entry(text).getByText(shownAs[kinds[work]])).toBeVisible();
  };

  const note = await addEntries(context, 'Mitosis', [
    { text: question, kind: 'question' },
    { text: copied, kind: 'note' },
    { text: draft, kind: 'note' }
  ]);

  await openEntry(context, note.id);

  const answers = plan('answer');

  await act('How many', copy.NoteAnswerQuestion);
  await stopped('How many', 'answer', answers);
  const conversions = plan('convert');

  await act('Spindle fibres', copy.NoteConvertText);
  await stopped('Spindle fibres', 'convert', conversions);
  const summaries = plan('summarize');

  await act('Anaphase pulls', copy.NoteSummarize);
  await page
    .getByRole('dialog', { name: copy.NoteSummarize })
    .getByRole('button', { name: copy.NoteApplyAction, exact: true })
    .click();
  await stopped('Anaphase pulls', 'summarize', summaries);

  return note;
}

test('Board AI note work paused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const reasons = [copy.NoteWaitAuth, copy.NoteWaitConfig, copy.NoteWaitModel];
  const entries = page.locator('[data-role="user"]');

  await startWork(context, { answer: 'auth', convert: 'config', summarize: 'model_unavailable' });
  await aiSettings.everywhere(async () => {
    await expectScreenshot('waiting', {
      ready: async () => {
        for (const reason of reasons)
          await expect(entries.getByText(reason, { exact: true })).toHaveCount(1);
      }
    });
  });

  const settings = entries.getByRole('button', {
    name: copy.AiReadinessOpenSettings,
    exact: true
  });

  await expect(settings).toHaveCount(reasons.length);
  const request = requests(context);
  // Opening AI models checks them again, which already resumes work that waits for a change.
  const resumed = [
    request.answer(),
    request.convert(),
    request.summarize(),
    ...[published, converted, summary].map((text) => names(context, text))
  ];

  await aiSettings.visit(
    entries.filter({ hasText: question }).getByRole('button', {
      name: copy.AiReadinessOpenSettings,
      exact: true
    })
  );
  await aiSettings.reconnect();
  await Promise.all(resumed.map(({ called }) => called));
  await expect(page.getByText(answer)).toBeVisible();

  for (const reason of reasons)
    await expect(page.getByText(reason, { exact: true })).toHaveCount(0);
});

test('Board AI note work failed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };

  await startWork(context, {
    answer: 'rate_limited',
    convert: 'transient',
    summarize: 'rate_limited'
  });
  await aiSettings.everywhere(async () => {
    await expectScreenshot('failed', {
      ready: () => expect(page.getByText(copy.NoteConversionFailed, { exact: true })).toBeVisible()
    });
  });

  const entry = (text: string) => page.locator('[data-role="user"]').filter({ hasText: text });
  const failed = entry(question);
  const summarizing = entry(draft);

  await expect(failed.getByText(copy.NoteAnswerFailed, { exact: true })).toBeVisible();
  await expect(summarizing.getByText(copy.NoteSummarizeFailed, { exact: true })).toBeVisible();
  await aiSettings.visit(
    failed.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true })
  );

  // The card repeats the request itself, with what the student asked for the first time.
  const repeated = requests(context).summarize();
  const renamed = names(context, summary);

  await summarizing.getByRole('button', { name: copy.Retry, exact: true }).click();
  await Promise.all([repeated.called, renamed.called]);
  await expect(
    page.getByRole('region', { name: copy.NoteNotebook }).getByText(summary)
  ).toBeVisible();

  requests(context).answer();
  const named = names(context, published);

  await pressAction(failed, copy.NoteRetryAnswer);
  await expect(page.getByText(answer)).toBeVisible();
  await named.called;
});

const scan = new URL(
  '../../../../tooling/scripts/seed/fixtures/files/mitosis/metaphase.png',
  import.meta.url
);

/** Uploads the same scanned page once per refusal and runs each extraction until it waits or fails. */
async function refuseScans(context: Context, kinds: readonly ErrorKind[]) {
  const { rpc, study, ai } = context;
  const { client } = rpc;
  const bytes = await Bun.file(scan).bytes();
  const input = {
    prompt: 'Transcribe all 1 page(s) in order.',
    data: bytes.toBase64(),
    mediaType: 'image/png'
  };

  await study.notes.connect();
  const project = await client.projects.create({ name: 'Cell biology' });
  const sources = new Map<ErrorKind, string>();

  for (const kind of kinds) {
    const attempts = attemptsOf(kind, 3, () =>
      ai.failNext(study.agents.visionTranscription, { input, error: refused(kind) })
    );
    const source = await client.sources.create({
      name: `metaphase-${sources.size + 1}.png`,
      projectId: project.id,
      bytes
    });

    await exhaust(context, sourceIngestionWorkflow, attempts);
    sources.set(kind, `/projects/${project.id}/sources/${source.id}?fromUploads=1`);
  }

  const accept = (text: string) =>
    ai.next(study.agents.visionTranscription, {
      input,
      output: { pages: [{ page: 1, blocks: [{ kind: 'paragraph', text }] }] }
    });

  return { project, sources, accept };
}

const waitKinds = ['auth', 'config', 'model_unavailable'] as const;

/** A readable original says that reading its text is what waits. */
const extractionWaits = {
  auth: copy.MaterialExtractionWaitAuth,
  config: copy.MaterialExtractionWaitConfig,
  model_unavailable: copy.MaterialExtractionWaitModel
} as const;

const transcribed = 'Chromosomes line up at the metaphase plate.';

/** The provider read every material, and the phone's details sheet now offers each one's text. */
async function expectTranscribed(
  { page, rpc, expect }: Context,
  materials: Iterable<string>,
  calls: readonly Attempt[]
) {
  await Promise.all(calls.map(({ called }) => called));
  await expect
    .poll(async () => {
      const { items } = await rpc.client.workflows.executions({
        workflows: [sourceIngestionWorkflow],
        limit: 10
      });

      return items.filter(({ status }) => status !== 'completed');
    })
    .toEqual([]);

  for (const material of materials) {
    await page.goto(material);
    await page.getByRole('button', { name: copy.UploadedMaterialsDetails, exact: true }).click();
    await page
      .getByRole('dialog', { name: copy.UploadedMaterialsDetails, exact: true })
      .getByRole('button', { name: copy.MaterialExtractedTextOpen, exact: true })
      .click();
    await expect(
      page
        .getByRole('dialog', { name: copy.UploadedMaterialsText, exact: true })
        .getByText(transcribed, { exact: true })
    ).toBeVisible();
  }
}

test('Board AI extraction paused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const reader = page.locator('[data-materials-reader]');
  const original = reader.getByRole('img', { name: 'metaphase' });
  const notice = (kind: (typeof waitKinds)[number]) =>
    reader.getByText(extractionWaits[kind], { exact: true }).first();
  const { sources, accept } = await refuseScans(context, waitKinds);

  await aiSettings.everywhere(async () => {
    await page.goto(sources.get('auth')!);
    await expectScreenshot('paused-auth', {
      ready: async () => {
        await expect(notice('auth')).toBeVisible();
        await expect(original).toBeVisible();
      }
    });
    await page.goto(sources.get('config')!);
    await expectScreenshot('paused-config', {
      ready: async () => {
        await expect(notice('config')).toBeVisible();
        await expect(original).toBeVisible();
      }
    });
    await page.goto(sources.get('model_unavailable')!);
    await expectScreenshot('paused-model', {
      ready: async () => {
        await expect(notice('model_unavailable')).toBeVisible();
        await expect(original).toBeVisible();
      }
    });
  });

  const calls = waitKinds.map(() => accept(transcribed));

  await aiSettings.visit(
    reader.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true })
  );
  await aiSettings.reconnect();
  await expect(reader.getByText(extractionWaits.model_unavailable, { exact: true })).toHaveCount(0);
  await expectTranscribed(context, sources.values(), calls);
});

test('Board AI note materials paused', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const { project, sources, accept } = await refuseScans(context, ['auth']);
  const note = await rpc.client.notes.createUntitledNote({ project: project.id });
  const reader = page.getByLabel('metaphase-1.png', { exact: true });
  const notice = reader.getByText(extractionWaits.auth, { exact: true });

  await page.goto(`/notes/${note.id}`);
  await page.getByRole('button', { name: copy.NoteSourcesOpen, exact: true }).click();
  await page.getByRole('button', { name: 'metaphase-1.png', exact: true }).click();

  await aiSettings.everywhere(async () => {
    await expectScreenshot('beside-note', {
      ready: async () => {
        await expect(notice).toBeVisible();
        await expect(reader.getByRole('img', { name: 'metaphase' })).toBeVisible();
      }
    });
  });

  const call = accept(transcribed);

  await aiSettings.visit(
    reader.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true })
  );
  await aiSettings.reconnect();
  await expect(notice).toHaveCount(0);
  await expectTranscribed(context, sources.values(), [call]);
});

test('Board AI extraction failed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const reader = page.locator('[data-materials-reader]');
  const failureKinds = ['unsupported', 'rate_limited', 'transient'] as const;
  const { sources, accept } = await refuseScans(context, failureKinds);
  const alert = reader.getByRole('alert', { name: copy.MaterialExtractionFailedTitle });

  await aiSettings.everywhere(async () => {
    await page.goto(sources.get('unsupported')!);
    await expectScreenshot('failed-model-rejected', {
      ready: () => expect(alert).toContainText(copy.SourceExtractionModelRejected)
    });
    await page.goto(sources.get('rate_limited')!);
    await expectScreenshot('failed-rate-limited', {
      ready: () => expect(alert).toContainText(shownAs.rate_limited)
    });
    await page.goto(sources.get('transient')!);
    await expectScreenshot('failed-no-response', {
      ready: () => expect(alert).toContainText(shownAs.transient)
    });
  });

  const settings = alert.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true });

  // A provider that did not respond needs no change in Settings.
  await expect(settings).toHaveCount(0);
  const accepted = accept(transcribed);

  await alert.getByRole('button', { name: copy.UploadedMaterialsRetry, exact: true }).click();
  await accepted.called;
  await expect(alert).toBeHidden();
  await page.goto(sources.get('rate_limited')!);
  await aiSettings.visit(settings);
});

test('Board AI note materials failed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const { project, sources, accept } = await refuseScans(context, ['rate_limited']);
  const note = await rpc.client.notes.createUntitledNote({ project: project.id });
  const reader = page.getByLabel('metaphase-1.png', { exact: true });
  const alert = reader.getByRole('alert', { name: copy.MaterialExtractionFailedTitle });

  await page.goto(`/notes/${note.id}`);
  await page.getByRole('button', { name: copy.NoteSourcesOpen, exact: true }).click();
  await page.getByRole('button', { name: 'metaphase-1.png', exact: true }).click();

  await aiSettings.everywhere(async () => {
    await expectScreenshot('beside-note-failed', {
      ready: () => expect(alert).toContainText(shownAs.rate_limited)
    });
  });

  await aiSettings.visit(
    alert.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true })
  );
  const call = accept(transcribed);

  await alert.getByRole('button', { name: copy.UploadedMaterialsRetry, exact: true }).click();
  await expect(alert).toBeHidden();
  await expectTranscribed(context, sources.values(), [call]);
});

test('Board AI activity waiting', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const dialog = page.getByRole('dialog', { name: copy.Settings });
  const details = page.getByRole('dialog', { name: copy.AgentActivityDetails });

  const { sources, accept } = await refuseScans(context, waitKinds);

  await page.goto('/notes');
  await page.getByRole('button', { name: copy.Settings, exact: true }).click();
  await dialog
    .getByRole('navigation')
    .getByRole('button', { name: copy.AiActivityTitle, exact: true })
    .click();
  await aiSettings.everywhere(async () => {
    await expectScreenshot('rows', {
      ready: async () => {
        for (const kind of waitKinds) await expect(dialog.getByText(shownAs[kind])).toBeVisible();
      }
    });

    for (const kind of waitKinds) {
      await dialog.getByText(shownAs[kind]).click();
      await expectScreenshot(`details-${kind.replace('_', '-')}`, {
        ready: () => expect(details.getByText(shownAs[kind], { exact: true })).toBeVisible()
      });
      await details.press('Escape');
      await expect(details).toBeHidden();
    }
  });

  // Opening the AI models refreshes their catalog, which wakes every paused scan.
  const calls = waitKinds.map(() => accept(transcribed));

  await dialog.getByText(shownAs.auth).click();
  await details.getByRole('button', { name: copy.AiSettingsTitle, exact: true }).click();
  await expect(details).toBeHidden();
  await expect(
    dialog.getByRole('heading', { name: copy.AiSettingsTitle, exact: true })
  ).toBeVisible();
  await expectTranscribed(context, sources.values(), calls);
});

test('Board AI note title paused and failed', async ({
  page,
  rpc,
  app,
  study,
  ai,
  expect,
  expectScreenshot,
  aiSettings
}) => {
  const context = { page, rpc, app, study, ai, expect, expectScreenshot };
  const note = await addEntries(context, 'Mitosis', [{ text: draft, kind: 'note' }]);
  const input = {
    prompt: JSON.stringify({ title: 'Mitosis', messages: [{ role: 'user', text: draft }] })
  };
  const row = page
    .getByRole('complementary', { name: copy.SidebarNavigation })
    .getByRole('link', { name: 'Mitosis' });
  const menu = page.getByRole('menu');
  const item = (name: string) => menu.getByRole('menuitem', { name, exact: true });
  const request = async (kind: ErrorKind) => {
    const attempts = attemptsOf(kind, 3, () =>
      ai.failNext(study.agents.title, { input, error: refused(kind) })
    );

    await row.click({ button: 'right' });
    await item(copy.RegenerateTitle).click();
    await exhaust(context, 'notes.title', attempts);
  };

  const toast = page.getByRole('dialog').filter({ hasText: copy.TitleGenerationFailed });
  const openSidebar = async () => {
    await expect(page.getByRole('main')).toBeVisible();
    const toggle = page.getByRole('main').getByRole('button', { name: copy.ToggleSidebar });

    if (await toggle.isVisible()) await toggle.click();
  };

  await page.goto(`/notes/${note.id}`);
  await aiSettings.everywhere(async () => {
    await openSidebar();
    await request('auth');
    await row.click({ button: 'right' });
    await expectScreenshot('title-paused', {
      ready: () => expect(item(copy.RegenerateTitlePaused)).toBeVisible()
    });
    ai.next(study.agents.title, { input, output: 'Mitosis' });
    await aiSettings.reconnect();
    await expect(item(copy.RegenerateTitle)).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await request('rate_limited');
    // A hovered toast stays open.
    await toast.hover();
    await expectScreenshot('title-failed', {
      ready: () => expect(toast).toContainText(copy.AiFailureRateLimited)
    });
    await toast.getByRole('button', { name: copy.Close, exact: true }).click();
    await expect(toast).toBeHidden();
  });
  await openSidebar();
  await request('rate_limited');
  await aiSettings.visit(
    toast.getByRole('button', { name: copy.AiReadinessOpenSettings, exact: true })
  );
});
