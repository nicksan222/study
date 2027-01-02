import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { PageId, ProjectId, ShortId } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';
import { PagesService } from '#pages';
import { project_sources } from '#schema';
import { exampleScenes } from '#test/short-scenes';
import { settleShortWriting, vocabularyScene } from '#test/shorts';
import { settleSourceIngestion } from '#test/source-workflows';

import type { ComposeShortInput } from './dto/shorts.dto.ts';

const takeaway = exampleScenes.en.find(({ scene }) => scene === 'takeaway') as
  | ComposeShortInput['scenes'][number]
  | undefined;

const planning = (prompt: string) => prompt.includes('sequences');

/** Plans one short per request, titled `Short 1`, `Short 2` and so on, and keeps what it read. */
async function openFeed(refuse: () => boolean = () => false) {
  const plans: string[] = [];
  const model = new FakeModel(({ options }) => {
    const prompt = JSON.stringify(options.prompt.filter(({ role }) => role === 'user'));

    if (refuse()) return { object: providerError(400, { message: 'Refused' }) };

    if (planning(prompt)) plans.push(prompt);

    const title = `Short ${plans.length}`;

    return {
      object: planning(prompt)
        ? { topics: [{ title, focus: 'Cells', sequence: 'explain_concept', pictures: [] }] }
        : {
            title,
            scenes: [
              { scene: 'bold_claim', say: 'Cells need energy.', claim: 'Cells need energy' },
              { scene: 'takeaway', say: 'They eat.', takeaway: 'Cells eat', symbol: null }
            ]
          }
    };
  });
  const app = await createTestApp({
    account: { subject: 'student', clientId: 'study', refreshToken: 'test', sharing: true },
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  onTestFinished(() => app.close());

  return { app, plans, project: await app.client.projects.create({ name: 'Biology' }) };
}

const text = (words: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: words, marks: [] }] });

const meta = {
  extractor: null,
  extractorVersion: 1,
  provider: null,
  durationMs: null,
  pageCount: null,
  refiners: [],
  waitingFor: [],
  corrected: false,
  omissions: []
};

async function addPage(app: TestApp, projectId: ProjectId, words: string): Promise<PageId> {
  const pages = app.get(PagesService);
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Notes',
    document: { blocks: [text(words)], meta }
  });

  await pages.attachProject({ pageId: page.id, projectId });

  return page.id;
}

async function addSource(app: TestApp, projectId: ProjectId, words: string) {
  const { id } = await app.client.sources.create({
    name: `${words.replaceAll(' ', '-')}.txt`,
    bytes: new TextEncoder().encode(words),
    projectId
  });

  await settleSourceIngestion(app);

  return id;
}

const compose = (app: TestApp, projectId: ProjectId, title: string, parts = 1) =>
  app.client.shorts.compose({
    title,
    style: 'notebook',
    projectId,
    scenes: [parts > 1 ? vocabularyScene(50) : takeaway!]
  });

const more = (app: TestApp, projectId: ProjectId) =>
  app.client.shorts.more({ projectId, topic: 'More shorts' });

/** The whole feed in the order it plays, read this many shorts at a time. */
async function play(app: TestApp, projectId: ProjectId, limit = 100) {
  const played: { id: ShortId; name: string }[] = [];
  let after: ShortId | undefined;

  // A feed that repeats itself would never end.
  for (let page = 0; page < 30; page++) {
    const { items, next } = await app.client.shorts.list({
      limit,
      order: 'oldest',
      projectId,
      after
    });

    played.push(...items.map(({ id, title, part }) => ({ id, name: `${title} ${part}` })));

    if (next === null) return played;

    after = next;
  }

  throw new Error('The feed does not end');
}

test('asking for more reaches every source and page before it repeats one', async () => {
  const { app, plans, project } = await openFeed();
  const words = Array.from({ length: 7 }, (_, index) => `Material number ${index} on cells`);
  const [linked, page, ...added] = words;

  for (const each of added) await addSource(app, project.id, each);

  const other = await app.client.projects.create({ name: 'History' });
  const sourceId = await addSource(app, other.id, linked!);

  await app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.insert(project_sources).values({ project_id: project.id, source_id: sourceId }).run()
    );
  await addPage(app, project.id, page!);
  await addPage(app, project.id, ' ');
  await compose(app, project.id, 'Energy');

  const read = async () => {
    expect(await more(app, project.id)).toEqual({ outcome: 'started' });
    await settleShortWriting(app);

    return words.filter((each) => plans.at(-1)!.includes(each));
  };
  const [first, second, third] = [await read(), await read(), await read()];

  // Four at a time: the second request takes the three left and the one used longest ago.
  expect(first).toHaveLength(4);
  expect(second).toHaveLength(4);
  expect(new Set([...first, ...second])).toEqual(new Set(words));
  expect(third.filter((each) => !second.includes(each))).toHaveLength(3);
  expect((await app.client.shorts.list({ limit: 50, projectId: project.id })).items).toMatchObject([
    { title: 'Short 3', style: 'notebook' },
    { title: 'Short 2' },
    { title: 'Short 1' },
    { title: 'Energy' }
  ]);
});

test('the planner is told the titles its subject has, newest first, and no others', async () => {
  const { app, plans, project } = await openFeed();
  const other = await app.client.projects.create({ name: 'History' });

  await addPage(app, project.id, 'Cells need energy');
  await compose(app, other.id, 'Rome');
  await compose(app, project.id, 'Energy', 2);
  await compose(app, project.id, 'Enzymes');
  await more(app, project.id);
  await settleShortWriting(app);

  expect(plans).toHaveLength(1);
  expect(plans[0]!.replaceAll('\\', '')).toContain('"alreadyMade":["Enzymes","Energy"]');
});

test('asking twice at once makes one request', async () => {
  const { app, project } = await openFeed();

  await addPage(app, project.id, 'Cells need energy');
  await compose(app, project.id, 'Energy');

  const outcomes = await Promise.all([more(app, project.id), more(app, project.id)]);

  expect(outcomes.map(({ outcome }) => outcome).toSorted()).toEqual(['started', 'underway']);
  await settleShortWriting(app);
  expect((await play(app, project.id)).map(({ name }) => name)).toEqual(['Energy 1', 'Short 1 1']);
});

test('a failed request stops the feed of its subject until the student discards it', async () => {
  let refusing = true;
  const { app, project } = await openFeed(() => refusing);
  const other = await app.client.projects.create({ name: 'History' });

  for (const { id } of [project, other]) {
    await addPage(app, id, 'Cells need energy');
    await compose(app, id, 'Energy');
  }

  await more(app, project.id);
  await settleShortWriting(app);
  refusing = false;

  expect(await more(app, project.id)).toEqual({ outcome: 'failed' });
  expect(await more(app, other.id)).toEqual({ outcome: 'started' });
  await settleShortWriting(app);

  const [failed] = await app.client.shorts.requests();

  await app.client.shorts.deleteRequest({ requestId: failed!.id });
  expect(await more(app, project.id)).toEqual({ outcome: 'started' });
});

test('discarding failed requests moves the feed on to material they did not use', async () => {
  const { app, project } = await openFeed(() => true);

  for (let page = 0; page < 9; page++) await addPage(app, project.id, `Cells, page ${page}`);

  await compose(app, project.id, 'Energy');

  const failAndDiscard = async () => {
    expect(await more(app, project.id)).toEqual({ outcome: 'started' });
    await settleShortWriting(app);

    const [failed] = await app.client.shorts.requests();

    expect(failed).toMatchObject({ status: 'failed' });
    await app.client.shorts.deleteRequest({ requestId: failed!.id });

    return failed!.inputs.map((input) => (input.kind === 'page' ? input.versionId : undefined));
  };
  const [first, second, third] = [
    await failAndDiscard(),
    await failAndDiscard(),
    await failAndDiscard()
  ];

  // Four at a time: the third request takes the page left and the three used longest ago.
  expect(new Set([...first, ...second]).size).toBe(8);
  expect(new Set([...first, ...second, ...third]).size).toBe(9);
  expect(third.slice(1)).toEqual(first.slice(0, 3));
});

test('a subject starts only once a style was chosen, and only with something to read', async () => {
  const { app, project } = await openFeed();

  await addPage(app, project.id, ' ');
  expect(await more(app, project.id)).toEqual({ outcome: 'not_started' });

  await compose(app, project.id, 'Energy');
  expect(await more(app, project.id)).toEqual({ outcome: 'nothing_to_read' });
  expect(await app.client.shorts.requests()).toEqual([]);
});

test('a source that went bad does not keep a subject from its other material', async () => {
  const { app, plans, project } = await openFeed();
  const bad = await addSource(app, project.id, 'Broken words');

  await addSource(app, project.id, 'Readable words');
  await compose(app, project.id, 'Energy');
  await app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.run(sql`UPDATE source_processing SET revision = revision + 1 WHERE source_id = ${bad}`)
    );

  expect(await more(app, project.id)).toEqual({ outcome: 'started' });
  await settleShortWriting(app);
  expect(plans[0]).toContain('Readable words');
  expect(plans[0]).not.toContain('Broken words');
});

test('the feed plays the oldest request first and each series in order, page by page', async () => {
  const { app, project } = await openFeed();
  const other = await app.client.projects.create({ name: 'History' });

  await compose(app, project.id, 'Energy');
  await compose(app, project.id, 'Words', 2);
  await compose(app, other.id, 'Rome');
  await compose(app, project.id, 'Enzymes');

  const whole = await play(app, project.id);
  const names = whole.map(({ name }) => name);
  const parts = names.length - 2;

  expect(parts).toBeGreaterThan(1);
  expect(names).toEqual([
    'Energy 1',
    ...Array.from({ length: parts }, (_, index) => `Words ${index + 1}`),
    'Enzymes 1'
  ]);
  expect(await play(app, project.id, 1)).toEqual(whole);
  expect(await play(app, project.id, 2)).toEqual(whole);
});

test('a list refuses the cursor of the other order', async () => {
  const { app, project } = await openFeed();

  await compose(app, project.id, 'Energy');
  const [short] = await play(app, project.id);
  const { id } = short!;

  for (const input of [{ order: 'oldest' as const, before: id }, { after: id }])
    await expect(app.client.shorts.list({ limit: 1, ...input })).rejects.toThrow();
});

test('the feed opens on the first short not watched, or on the last one, also after a restart', async () => {
  const { app, project } = await openFeed();
  const { client } = app;

  expect(await client.shorts.start({ projectId: project.id })).toEqual({ id: null });

  await compose(app, project.id, 'Words', 2);
  await compose(app, project.id, 'Enzymes');

  const played = await play(app, project.id);
  const [first, second] = played;

  expect(await client.shorts.start({ projectId: project.id })).toEqual({ id: first!.id });
  await client.shorts.watched({ id: first!.id });
  await client.shorts.watched({ id: first!.id });
  expect(await client.shorts.get({ id: first!.id })).toMatchObject({ watched: true });
  expect(await client.shorts.get({ id: second!.id })).toMatchObject({ watched: false });

  await client.shorts.redraw({ id: first!.id, style: 'bold' });
  await using reopened = await app.reopen();
  const { shorts } = reopened.client;

  expect(await shorts.get({ id: first!.id })).toMatchObject({ style: 'bold', watched: true });
  expect(await shorts.start({ projectId: project.id })).toEqual({ id: second!.id });

  for (const { id } of played) await shorts.watched({ id });

  expect(await shorts.start({ projectId: project.id })).toEqual({ id: played.at(-1)!.id });
});

test('a short that was deleted cannot be watched', async () => {
  const { app, project } = await openFeed();

  await compose(app, project.id, 'Energy');
  const [short] = await play(app, project.id);

  await app.client.shorts.delete({ id: short!.id });
  await expect(app.client.shorts.watched({ id: short!.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
});
