import { createCanvas } from '@napi-rs/canvas';
import { FakeModel, overrideModels } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { ContentInput } from '@study/server/api';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';
import { z } from 'zod';

import { DatabaseService } from '#core/database';
import { OutboxDispatcher } from '#core/outbox';
import { stringify } from '#core/workflows';
import { PagesService } from '#pages';
import { ProjectsService } from '#projects';
import { workflow_agent_runs, workflow_instances, workflow_journal } from '#schema';
import { settleShortVideos, settleShortWriting } from '#test/shorts';

import { writtenSceneSchema } from '../scenes/support/written-scene.ts';
import type { ShortTopic, WrittenScript } from '../support/short-writing.ts';

const evidence = 'Venus turns backwards, so the Sun rises in the west.';

const subject = 'Why Venus is odd';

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

const topic = (title: string, changes: Partial<ShortTopic> = {}): ShortTopic => ({
  title,
  focus: evidence,
  sequence: 'explain_concept',
  pictures: [],
  ...changes
});

/** A script as models return it: every field is present, and the unused ones are null. */
const script = (title: string, claim = 'Venus spins backwards'): WrittenScript => ({
  title,
  scenes: [
    { scene: 'bold_claim', say: 'On Venus the Sun rises in the west.', claim },
    {
      scene: 'takeaway',
      say: 'It spins the other way.',
      takeaway: 'Venus turns west',
      symbol: null
    }
  ]
});

/** Opens the application with writers that answer each prompt through `answer`. */
async function open(answer: (prompt: string) => unknown, delay?: (prompt: string) => number) {
  const prompts: string[] = [];
  const model = new FakeModel(({ options }) => {
    const asked = JSON.stringify(options.prompt.filter(({ role }) => role === 'user'));

    // Reading a picture added to the library uses the same model.
    if (asked.includes(subject)) prompts.push(asked);

    return { object: answer(asked), delay: delay?.(asked) ?? 0 };
  });
  const app = await createTestApp({
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  onTestFinished(() => app.close());

  return { app, prompts };
}

const planning = (prompt: string) => prompt.includes('sequences');

/** Plans at once, then writes for far longer than a test may take. */
const slowly = (prompt: string) => (planning(prompt) ? 0 : 600_000);

async function create(
  app: TestApp,
  input: { inputs?: ContentInput[]; sequence?: 'picture_tour' } = {}
) {
  const { requestId } = await app.client.shorts.create({
    topic: subject,
    style: 'bold',
    inputs: [],
    ...input
  });

  await settleShortWriting(app);

  return { requestId, items: (await app.client.shorts.list({ limit: 50, requestId })).items };
}

/** A page about Venus that shows one picture. */
async function illustratedPage(app: TestApp): Promise<ContentInput> {
  const project = await app.get(ProjectsService).create({ name: 'Planets' });
  const image = await app.client.sources.create({
    name: 'venus.png',
    bytes: new Uint8Array(createCanvas(40, 40).toBuffer('image/png')),
    projectId: project.id
  });
  const pages = app.get(PagesService);
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Venus',
    document: {
      blocks: [
        createBlock({ type: 'paragraph', inlines: [{ type: 'text', text: evidence, marks: [] }] }),
        createBlock({ type: 'image', sourceId: image.id, revision: 1, alt: 'Clouds of Venus' })
      ],
      meta
    }
  });

  await pages.attachProject({ pageId: page.id, projectId: project.id });

  return { kind: 'page', versionId: page.version!.id };
}

test('a topic without material is planned, written and drawn', async () => {
  const { app } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Backwards')] } : script('Backwards')
  );
  const { requestId, items } = await create(app);

  expect(items).toMatchObject([{ title: 'Backwards', status: 'rendering', style: 'bold' }]);
  expect(await app.client.shorts.requests()).toEqual([]);

  await settleShortVideos(app);
  expect((await app.client.shorts.list({ limit: 50, requestId })).items).toMatchObject([
    { status: 'ready' }
  ]);
});

/** Everything the finished background work still holds, as text. */
function remembered(app: TestApp): Promise<string> {
  return app
    .get(DatabaseService)
    .read(async (database) =>
      stringify([
        await database.select().from(workflow_instances).all(),
        await database.select().from(workflow_journal).all(),
        await database.select().from(workflow_agent_runs).all()
      ])
    );
}

test('deleting written shorts removes their words from the background work too', async () => {
  const { app } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Backwards')] } : script('Backwards')
  );
  const { items } = await create(app);

  await settleShortVideos(app);
  expect(await remembered(app)).toContain('Venus turns west');

  expect(await app.client.shorts.delete({ id: items[0]!.id })).toBe(true);
  expect(await remembered(app)).not.toContain('Venus turns west');
});

test('a writer is told what does not fit and corrects it', async () => {
  const { app, prompts } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    return prompt.includes('problemsWithEarlierVersion')
      ? script('Backwards')
      : script('Backwards', 'far too long '.repeat(40));
  });

  expect((await create(app)).items).toHaveLength(1);
  expect(prompts).toHaveLength(3);
  expect(prompts[2]).toMatch(/Scene 1: [^:]*claim/);
});

test('one short that cannot be written does not cost the student the others', async () => {
  const { app } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Hopeless'), topic('Backwards')] };

    return prompt.includes('Hopeless') ? { title: 'Hopeless', scenes: [] } : script('Backwards');
  });

  expect((await create(app)).items).toMatchObject([{ title: 'Backwards' }]);
});

test('a request with no usable script fails and can be asked for again', async () => {
  let usable = false;
  const { app } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    return usable ? script('Backwards') : { title: 'Backwards', scenes: [] };
  });
  const { requestId, items } = await create(app);

  expect(items).toEqual([]);
  expect(await app.client.shorts.requests()).toMatchObject([
    { id: requestId, status: 'failed', errorKind: 'model_unavailable' }
  ]);

  usable = true;
  await app.client.shorts.retry({ requestId });
  await settleShortWriting(app);
  expect((await app.client.shorts.list({ limit: 50, requestId })).items).toHaveLength(1);
});

test('a picture tour shows the pictures of its material to the writers and in the video', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt)
      ? { topics: [topic('Clouds', { sequence: 'explain_concept', pictures: [1, 9] })] }
      : {
          title: 'Clouds',
          scenes: [
            { scene: 'full_picture', say: 'Look at these clouds.', picture: 1, title: 'Clouds' }
          ]
        }
  );
  const { requestId } = await create(app, {
    inputs: [await illustratedPage(app)],
    sequence: 'picture_tour'
  });

  expect(prompts[0]).toContain('Clouds of Venus');
  expect(prompts[0]).toContain('Venus turns backwards');
  expect(prompts[1]).toContain('image/png');
  expect(prompts[1]).toContain('picture_tour');

  await settleShortVideos(app);
  expect((await app.client.shorts.list({ limit: 50, requestId })).items).toMatchObject([
    { status: 'ready' }
  ]);
});

test('shorts deleted while they are written are not published', async () => {
  let remove: () => Promise<unknown> = async () => undefined;
  const { app } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    void remove();

    return script('Backwards');
  });
  const { requestId } = await app.client.shorts.create({
    topic: subject,
    style: 'bold',
    inputs: []
  });
  let removed: Promise<unknown> | undefined;

  remove = async () => (removed ??= app.client.shorts.deleteRequest({ requestId }));
  await settleShortWriting(app);

  expect(await removed).toBe(true);
  expect(await app.client.shorts.list({ limit: 50 })).toMatchObject({ items: [] });
  expect(await app.client.shorts.requests()).toEqual([]);
});

test('deleting shorts does not wait for a writer that takes long', async () => {
  const writing = Promise.withResolvers<void>();
  const { app } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    writing.resolve();

    return script('Backwards');
  }, slowly);
  const { requestId } = await app.client.shorts.create({
    topic: subject,
    style: 'bold',
    inputs: []
  });

  await app.get(OutboxDispatcher).dispatch();
  await writing.promise;

  expect(await app.client.shorts.deleteRequest({ requestId })).toBe(true);
  expect(await app.client.shorts.requests()).toEqual([]);
});

test('writers are given a schema every provider accepts', () => {
  const schema = JSON.stringify(z.toJSONSchema(writtenSceneSchema));

  expect(schema).not.toMatch(/oneOf|maxLength|minItems/);
});
