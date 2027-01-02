import { createCanvas } from '@napi-rs/canvas';
import { FakeModel, overrideModels, providerError } from '@nestjs/ai/testing';
import { createBlock } from '@study/server/api';
import type { Block, ContentInput, ProjectId } from '@study/server/api';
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
import { SettingsService } from '#settings';
import { Language } from '#settings/api';
import { settleShortVideos, settleShortWriting, vocabularyScene } from '#test/shorts';

import { MOST_ROUNDS } from '../support/script-repair.ts';
import { writtenScriptSchema } from '../support/short-writing.ts';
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

async function openWith(model: FakeModel) {
  const app = await createTestApp({
    account: { subject: 'student', clientId: 'study', refreshToken: 'test', sharing: true },
    configure: (builder) => {
      overrideModels(builder, { medium: model });
    }
  });

  onTestFinished(() => app.close());

  return app;
}

/** Opens the application with writers that answer each prompt through `answer`. */
async function open(answer: (prompt: string) => unknown, delay?: (prompt: string) => number) {
  const prompts: string[] = [];
  const model = new FakeModel(({ options }) => {
    const asked = JSON.stringify(options.prompt.filter(({ role }) => role === 'user'));

    // Reading a picture added to the library uses the same model.
    if (asked.includes(subject)) prompts.push(asked);

    return { object: answer(asked), delay: delay?.(asked) ?? 0 };
  });
  const app = await openWith(model);

  return { app, prompts };
}

const planning = (prompt: string) => prompt.includes('sequences');

/** Plans at once, then writes for far longer than a test may take. */
const slowly = (prompt: string) => (planning(prompt) ? 0 : 600_000);

const itemsOf = async (app: TestApp, requestId: string) =>
  (await app.client.shorts.list({ limit: 50, requestId })).items;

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

  return { requestId, items: await itemsOf(app, requestId) };
}

const paragraph = (text: string) =>
  createBlock({ type: 'paragraph', inlines: [{ type: 'text', text, marks: [] }] });

/** Adds a page about Venus with these blocks to a new project. */
async function pageOf(app: TestApp, projectId: ProjectId, blocks: Block[]): Promise<ContentInput> {
  const pages = app.get(PagesService);
  const page = await pages.create({
    createKey: crypto.randomUUID(),
    inputs: [],
    citations: [],
    title: 'Venus',
    document: { blocks, meta }
  });

  await pages.attachProject({ pageId: page.id, projectId });

  return { kind: 'page', versionId: page.version!.id };
}

const png = (size: number) => new Uint8Array(createCanvas(size, size).toBuffer('image/png'));

/** The start of a TIFF file: enough to be stored as an image. */
const tiff = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x00, 0x00]);

/** A page about Venus that shows these pictures, described as "Clouds of Venus 1" and so on. */
async function illustratedPage(
  app: TestApp,
  images = [png(40)],
  alt = 'Clouds of Venus'
): Promise<ContentInput> {
  const project = await app.get(ProjectsService).create({ name: 'Planets' });
  const blocks = [paragraph(evidence)];

  for (const [index, bytes] of images.entries()) {
    const name = `venus-${index + 1}.${bytes === tiff ? 'tiff' : 'png'}`;
    const { id } = await app.client.sources.create({ name, bytes, projectId: project.id });

    blocks.push(
      createBlock({ type: 'image', sourceId: id, revision: 1, alt: `${alt} ${index + 1}` })
    );
  }

  return pageOf(app, project.id, blocks);
}

/** A page far longer than one prompt can hold. */
async function longPage(app: TestApp): Promise<ContentInput> {
  const project = await app.get(ProjectsService).create({ name: 'Planets' });

  return pageOf(
    app,
    project.id,
    Array.from({ length: 80 }, (_, index) => paragraph(`Fact ${index}. ${evidence.repeat(10)}`))
  );
}

const condensing = (prompt: string) => /Collect notes|Merge these notes/.test(prompt);

/** Notes that cite the first passage the prompt offers. */
const notes = (prompt: string, count = 1) => ({
  notes: Array.from({ length: count }, () => ({
    text: 'Venus spins the other way.',
    markers: [Number(/\[(\d+)\]/.exec(prompt)![1])]
  }))
});

test('a topic without material is planned, written and drawn', async () => {
  const { app } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Backwards')] } : script('Backwards')
  );
  const { requestId, items } = await create(app);

  expect(items).toMatchObject([{ title: 'Backwards', status: 'rendering', style: 'bold' }]);
  expect(await app.client.shorts.requests()).toEqual([]);

  await settleShortVideos(app);
  expect(await itemsOf(app, requestId)).toMatchObject([{ status: 'ready' }]);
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

test.each([
  [
    'has a text that is too long',
    script('Backwards', 'far too long '.repeat(40)),
    /Scene 1: [^:]*claim/,
    'Venus turns west'
  ],
  [
    'invents a scene',
    { title: 'Backwards', scenes: [{ scene: 'explosion', say: 'Boom.' }] },
    /explosion\\\\\\" is not a scene/,
    'Boom.'
  ],
  [
    'has far too many scenes',
    {
      title: 'Backwards',
      scenes: Array.from({ length: 30 }, () => script('Backwards').scenes[0])
    },
    /the script has 30 scenes/,
    'On Venus the Sun rises in the west.'
  ]
])(
  'a writer whose script %s is told so, and corrects it',
  async (_name, refused, problem, sentBack) => {
    const { app, prompts } = await open((prompt) => {
      if (planning(prompt)) return { topics: [topic('Backwards')] };

      return prompt.includes('earlierVersion') ? script('Backwards') : refused;
    });

    expect((await create(app)).items).toHaveLength(1);
    expect(prompts).toHaveLength(3);
    expect(prompts[2]).toMatch(problem);
    expect(prompts[2]).toContain(sentBack);
  }
);

/** Opens the application with a writer that sends these answers in turn, and then its last one. */
async function openWriting(...answers: unknown[]) {
  let round = 0;

  return open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    round += 1;

    return answers[Math.min(round, answers.length) - 1];
  });
}

const [opening, ending] = script('Backwards').scenes;

const tooLong = script('Backwards', 'far too long '.repeat(40)).scenes[0];

test('a writer that is wrong twice is asked twice more, and keeps its good scenes', async () => {
  const { app, prompts } = await openWriting(
    { title: 'Backwards', scenes: [tooLong, ending, tooLong] },
    { title: 'Backwards', scenes: [opening, ending, tooLong] },
    { title: 'Backwards', scenes: [opening, ending, opening] }
  );

  expect((await create(app)).items).toHaveLength(1);
  expect(prompts).toHaveLength(4);
  expect(prompts[2]).toMatch(/goodScenes[\\":]+\[2\]/);
  expect(prompts[3]).toMatch(/goodScenes[\\":]+\[1,2\]/);
});

test.each([
  ['has another shape', { answer: 'Venus' }],
  ['is only text', 'Here is a script about Venus.'],
  ['is empty', '']
])('an answer that %s is sent back to be written again', async (_name, answer) => {
  const { app, prompts } = await openWriting(answer, script('Backwards'));

  expect((await create(app)).items).toHaveLength(1);
  expect(prompts).toHaveLength(3);
  expect(prompts[2]).toContain('could not be read as a script');
});

test('a script that never comes right is published without its broken scene', async () => {
  const { app, prompts } = await openWriting({
    title: 'Backwards',
    scenes: [opening, tooLong, opening, ending]
  });
  const { items } = await create(app);

  expect(prompts).toHaveLength(1 + MOST_ROUNDS);
  expect(items).toMatchObject([{ title: 'Backwards' }]);
  expect(items[0]!.transcript).not.toContain('far too long');
});

test.each([
  ['names no short', []],
  ['leaves a short blank', [topic(' ', { focus: '' })]]
])('a plan that %s still gives the short that was asked for', async (_name, topics) => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt) ? { topics } : script('Backwards')
  );

  expect((await create(app)).items).toHaveLength(1);
  expect(prompts[1]!.split('Your task:')[1]).toContain(subject);
});

test('a short without pictures is never told as a picture tour', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt)
      ? { topics: [topic('Backwards', { sequence: 'picture_tour' })] }
      : script('Backwards')
  );

  expect((await create(app)).items).toHaveLength(1);
  expect(prompts.join()).not.toContain('picture_tour');
});

test.each([
  ['cannot be written', { title: 'Hopeless', scenes: [] }],
  ['has a writer that fails', providerError(400, { message: 'Refused' })]
])('one short that %s does not cost the student the others', async (_name, answer) => {
  const { app } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Hopeless'), topic('Backwards')] };

    return prompt.includes('Hopeless') ? answer : script('Backwards');
  });

  expect((await create(app)).items).toMatchObject([{ title: 'Backwards' }]);
  expect(await app.client.shorts.requests()).toEqual([]);
});

test('long material is condensed once, however many shorts are written from it', async () => {
  const condensed = async (shorts: number) => {
    const { app, prompts } = await open((prompt) => {
      if (condensing(prompt)) return notes(prompt, 30);

      return planning(prompt)
        ? { topics: Array.from({ length: shorts }, (_, index) => topic(`Short ${index}`)) }
        : script('Backwards');
    });
    const { items } = await create(app, { inputs: [await longPage(app)] });

    expect(items).toHaveLength(shorts);
    expect(prompts.filter((prompt) => !condensing(prompt))).toHaveLength(shorts + 1);

    // More notes than were asked for are still read, not refused.
    for (const prompt of prompts.filter((asked) => !condensing(asked)))
      expect(prompt.split('Venus spins the other way.')).toHaveLength(31);

    return prompts.filter(condensing).length;
  };
  const once = await condensed(1);

  expect(once).toBeGreaterThan(1);
  expect(await condensed(5)).toBe(once);
});

test('quitting while a script is written does not pay for the notes and the plan again', async () => {
  const writing = Promise.withResolvers<void>();
  let quit = false;
  const { app, prompts } = await open(
    (prompt) => {
      if (condensing(prompt)) return notes(prompt, 2);

      if (planning(prompt)) return { topics: [topic('Backwards')] };

      writing.resolve();

      return script('Backwards');
    },
    (prompt) => (quit || condensing(prompt) || planning(prompt) ? 0 : 600_000)
  );
  const { requestId } = await app.client.shorts.create({
    topic: subject,
    style: 'bold',
    inputs: [await longPage(app)]
  });

  await app.get(OutboxDispatcher).dispatch();
  await writing.promise;
  quit = true;

  const before = prompts.length;
  await using reopened = await app.reopen();

  await settleShortWriting(reopened);

  expect(await itemsOf(reopened, requestId)).toHaveLength(1);
  expect(prompts.slice(before).filter((asked) => condensing(asked) || planning(asked))).toEqual([]);
});

test('quitting while a script is corrected goes on with the correction', async () => {
  const correcting = Promise.withResolvers<void>();
  const isCorrection = (prompt: string) => prompt.includes('earlierVersion');
  let quit = false;
  const { app, prompts } = await open(
    (prompt) => {
      if (planning(prompt)) return { topics: [topic('Backwards')] };

      if (!isCorrection(prompt)) return { title: 'Backwards', scenes: [tooLong, ending] };

      correcting.resolve();

      return script('Backwards');
    },
    (prompt) => (quit || !isCorrection(prompt) ? 0 : 600_000)
  );
  const { requestId } = await app.client.shorts.create({
    topic: subject,
    style: 'bold',
    inputs: []
  });

  await app.get(OutboxDispatcher).dispatch();
  await correcting.promise;
  quit = true;

  await using reopened = await app.reopen();

  await settleShortWriting(reopened);

  expect(await itemsOf(reopened, requestId)).toHaveLength(1);
  // The plan, the script that was wrong, and its correction, asked again in the same words.
  expect(prompts).toHaveLength(4);
  expect(prompts[3]).toBe(prompts[2]);
});

test('a plan that goes over its limits is cut to them', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt)
      ? {
          topics: Array.from({ length: 7 }, (_, index) =>
            topic(`Short ${index}`, { focus: 'spin '.repeat(400), title: 'odd '.repeat(100) })
          )
        }
      : script('Backwards')
  );

  expect((await create(app)).items).toHaveLength(6);
  expect(prompts).toHaveLength(7);
  expect(prompts[1]!.split('spin ').length).toBeLessThan(400);
});

test('the student is told how many shorts were left out of a request that grew too long', async () => {
  const vocabulary = vocabularyScene(50);
  const words = {
    ...vocabulary,
    words: vocabulary.words.map((word) => ({ ...word, say: null }))
  };
  const { app } = await open((prompt) =>
    planning(prompt)
      ? { topics: ['One', 'Two', 'Three', 'Four'].map((title) => topic(title)) }
      : { title: 'Words', scenes: [words, words] }
  );
  const { items } = await create(app);
  const { parts } = items[0]!;

  expect(items.length).toBeLessThanOrEqual(30);
  expect(items.length).toBeLessThan(4 * parts);
  expect(items.map(({ leftOut }) => leftOut)).toEqual([
    ...items.slice(1).map(() => 0),
    4 * parts - items.length
  ]);
});

test('shorts keep the language they were started in', async () => {
  let change: () => Promise<unknown> = async () => undefined;
  const languages: string[] = [];
  const model = new FakeModel(async ({ instructions, options }) => {
    const asked = JSON.stringify(options.prompt);

    languages.push(/in (Italian|English)/.exec(instructions ?? '')?.[1] ?? 'none');

    if (!planning(asked)) return { object: script('Backwards') };

    await change();

    return { object: { topics: [topic('Backwards')] } };
  });
  const app = await openWith(model);
  const preferences = await app.client.settings.appSettings({});

  change = async () =>
    app.client.settings.saveAppSettings({ ...preferences, language: Language.ITALIAN });
  const { items } = await create(app);

  expect(await app.get(SettingsService).language()).toBe(Language.ITALIAN);
  expect(languages).toEqual(['English', 'English']);
  expect(items).toMatchObject([{ language: 'english' }]);
});

test('a request with no usable script fails and can be asked for again', async () => {
  let usable = false;
  const { app, prompts } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Backwards')] };

    return usable ? script('Backwards') : { title: 'Backwards', scenes: [] };
  });
  const { requestId, items } = await create(app);

  expect(items).toEqual([]);
  expect(await app.client.shorts.requests()).toMatchObject([
    { id: requestId, status: 'failed', errorKind: 'invalid_input' }
  ]);
  // One plan and every round a script is allowed: each of them is paid for, so there is an end.
  expect(prompts).toHaveLength(1 + MOST_ROUNDS);

  usable = true;
  await app.client.shorts.retry({ requestId });
  await settleShortWriting(app);
  expect(await itemsOf(app, requestId)).toHaveLength(1);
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
  expect(await itemsOf(app, requestId)).toMatchObject([{ status: 'ready' }]);
});

test('a picture tour needs no words in its material', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Clouds', { pictures: [1] })] } : script('Clouds')
  );
  const project = await app.get(ProjectsService).create({ name: 'Planets' });
  const { id } = await app.client.sources.create({
    name: 'venus.png',
    bytes: png(40),
    projectId: project.id
  });
  const image = createBlock({ type: 'image', sourceId: id, revision: 1, alt: '' });
  const inputs = [await pageOf(app, project.id, [image])];

  expect((await create(app, { inputs, sequence: 'picture_tour' })).items).toHaveLength(1);
  expect(prompts[0]).toContain('image/png');
});

test('a long description of a picture does not fill the prompt of its writers', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Clouds', { pictures: [1] })] } : script('Clouds')
  );
  const inputs = [await illustratedPage(app, [png(40)], 'wisp '.repeat(2000))];

  await create(app, { inputs });
  expect(prompts[1]!.split('Your task:')[1]!.split('wisp').length).toBeLessThan(100);
});

test('a picture tour shows every picture in exactly one short', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt)
      ? { topics: [topic('First', { pictures: [1, 2, 2, 3] }), topic('Second', { pictures: [3] })] }
      : script('Clouds')
  );

  await create(app, {
    inputs: [
      await illustratedPage(
        app,
        Array.from({ length: 18 }, (_, index) => png(20 + index))
      )
    ],
    sequence: 'picture_tour'
  });

  const [plan, ...scripts] = prompts;
  const numbersIn = (prompt: string) =>
    [...prompt.matchAll(/number\\+":(\d+)/g)].map(([, number]) => Number(number));

  expect(plan).toContain('Picture 12:');
  expect(plan).not.toContain('Picture 13:');
  expect(plan!.match(/shown\\+":false/g)).toHaveLength(6);
  expect(scripts.flatMap(numbersIn).toSorted((one, other) => one - other)).toEqual(
    Array.from({ length: 18 }, (_, index) => index + 1)
  );

  for (const prompt of scripts) expect(numbersIn(prompt).length).toBeLessThanOrEqual(8);
});

test('a script may only show the pictures its short was given', async () => {
  const showing = (picture: number) => ({
    title: 'Clouds',
    scenes: [{ scene: 'full_picture', say: 'Look at these clouds.', picture, title: 'Clouds' }]
  });
  const { app, prompts } = await open((prompt) => {
    if (planning(prompt)) return { topics: [topic('Clouds', { pictures: [2] })] };

    return showing(prompt.includes('earlierVersion') ? 2 : 1);
  });
  const inputs = [await illustratedPage(app, [png(20), png(30)])];

  expect((await create(app, { inputs })).items).toHaveLength(1);
  expect(prompts[2]).toContain('there is no picture 1; this short has 2');
});

test('a picture that cannot be drawn is not offered to the writers', async () => {
  const { app, prompts } = await open((prompt) =>
    planning(prompt) ? { topics: [topic('Clouds')] } : script('Clouds')
  );

  await create(app, { inputs: [await illustratedPage(app, [tiff, png(40)])] });

  expect(prompts[0]).toMatch(/number\\+":1,\\+"description\\+":\\+"Clouds of Venus 2/);
  expect(prompts[0]!.split('Your task:')[1]).not.toContain('Clouds of Venus 1');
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
  const schema = JSON.stringify(z.toJSONSchema(writtenScriptSchema));

  expect(schema).not.toMatch(/oneOf|maxLength|minItems|default/);
});
