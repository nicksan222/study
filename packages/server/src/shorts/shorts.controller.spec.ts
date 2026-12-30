import { createCanvas } from '@napi-rs/canvas';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import type { ShortId } from '#api/ids';
import { DatabaseService, decodeArtifact } from '#core/database';
import { withSnapshot } from '#core/database/bun';
import { shorts as shortsTable } from '#schema';
import { narratedLineSeconds, ScriptedNarrator, serveVoice } from '#test/narrator';
import { exampleScenes } from '#test/short-scenes';
import { settleShortVideos, vocabularyScene } from '#test/shorts';

import type { ComposeShortInput } from './dto/shorts.dto.ts';
import { ShortsService } from './shorts.service.ts';

type LooseScene = ComposeShortInput['scenes'][number];

const scene = (name: string): LooseScene =>
  exampleScenes.en.find((example) => example.scene === name) as LooseScene;

const vocabulary = vocabularyScene(50);

async function compose(app: TestApp, scenes: LooseScene[], title = 'Why cells need energy') {
  const { requestId } = await app.client.shorts.compose({ title, style: 'bold', scenes });

  await settleShortVideos(app);

  return (await app.client.shorts.list({ limit: 50, requestId })).items;
}

const isJpeg = (bytes: Uint8Array) => expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xd8]);

const isMp4 = (bytes: Uint8Array) =>
  expect(new TextDecoder().decode(bytes.subarray(4, 8))).toBe('ftyp');

test('a composed short is drawn in the background and is still there after a restart', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')]);

  expect(short).toMatchObject({ status: 'ready', part: 1, parts: 1, voiced: false });
  isMp4(await app.client.shorts.video({ id: short!.id }));

  await using reopened = await app.reopen();

  isMp4(await reopened.client.shorts.video({ id: short!.id }));
  isJpeg(await reopened.client.shorts.poster({ id: short!.id }));
  expect(await reopened.client.shorts.storage()).toMatchObject({ bytes: short!.bytes });
});

test('an installed narrator reads each line, and the short takes as long as the reading', async () => {
  const narrator = new ScriptedNarrator();
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });

  await app.client.voice.installNarrator({});
  const [short] = await compose(app, [scene('big_question'), scene('takeaway')]);
  const { lines, language } = narrator.requests[0]!;

  expect(short).toMatchObject({ status: 'ready', voiced: true });
  expect(language).toBe('en');
  expect(lines.join(' ')).toBe(short!.transcript);
  expect(short!.durationMs).toBeGreaterThan(lines.length * narratedLineSeconds * 1000);

  using input = new Input({
    formats: ALL_FORMATS,
    source: new BufferSource(await app.client.shorts.video({ id: short!.id }))
  });
  const track = await input.getPrimaryAudioTrack();

  expect(track?.codec).toBe('aac');
  expect(Math.abs((await track!.computeDuration()) * 1000 - short!.durationMs!)).toBeLessThan(200);
});

test('quitting while a short is read aloud reads and draws it again at the next start', async () => {
  const reading = Promise.withResolvers<void>();
  const narrator = new ScriptedNarrator();
  const read = narrator.speak.bind(narrator);

  narrator.speak = async (_input, cancellation) => {
    reading.resolve();
    await new Promise((resolve) => cancellation.addEventListener('abort', resolve, { once: true }));

    throw new StudyError('cancelled', 'The reading was stopped');
  };
  await using app = await createTestApp({ fetch: serveVoice, configure: narrator.configure });

  await app.client.voice.installNarrator({});
  const composing = compose(app, [scene('takeaway')]).catch(() => undefined);

  await reading.promise;
  narrator.speak = read;
  await using reopened = await app.reopen();

  await composing;
  await settleShortVideos(reopened);
  expect((await reopened.client.shorts.list({ limit: 50 })).items).toMatchObject([
    { status: 'ready', voiced: true }
  ]);
});

test('a redrawn short replaces its video', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')]);
  const before = await app.client.shorts.video({ id: short!.id });

  await app.client.shorts.redraw({ id: short!.id, style: 'chalkboard' });
  expect(await app.client.shorts.get({ id: short!.id })).toMatchObject({ status: 'rendering' });
  await settleShortVideos(app);

  expect(await app.client.shorts.get({ id: short!.id })).toMatchObject({
    status: 'ready',
    style: 'chalkboard'
  });
  expect(Buffer.from(await app.client.shorts.video({ id: short!.id })).equals(before)).toBe(false);
});

test('a short written under wider limits is still listed and drawn again', async () => {
  await using app = await createTestApp();
  const { requestId } = await app.client.shorts.compose({
    title: 'Leaves',
    style: 'bold',
    scenes: [scene('quick_quiz')]
  });
  const tooLong = 'Photosynthesis feeds every leaf '.repeat(6).trim();

  await app.get(DatabaseService).transaction([], async (tx) => {
    const stored = await tx.select({ pages: shortsTable.pages }).from(shortsTable).get();
    const stretched = stored!.pages
      .replaceAll(/"question":"[^"]*"/g, `"question":"${tooLong}"`)
      .replace(/"options":\["[^"]*"/, `"options":["${tooLong}"`);

    await tx.update(shortsTable).set({ title: tooLong, pages: stretched }).run();
  });

  const { items } = await app.client.shorts.list({ limit: 50, requestId });

  expect(items).toMatchObject([{ title: tooLong, question: { question: tooLong } }]);

  await app.client.shorts.redraw({ id: items[0]!.id, style: 'notebook' });
  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id: items[0]!.id })).toMatchObject({
    status: 'ready',
    style: 'notebook',
    errorKind: null
  });
});

test('a long list becomes a series, listed in the order to watch it', async () => {
  await using app = await createTestApp();
  const { requestId } = await app.client.shorts.compose({
    title: 'Words from the Alps',
    style: 'notebook',
    scenes: [vocabulary]
  });
  const { items } = await app.client.shorts.list({ limit: 50, requestId });

  expect(items.length).toBeGreaterThan(1);
  expect(items.map(({ part }) => part)).toEqual(items.map((_, index) => index + 1));
  expect(new Set(items.map(({ parts }) => parts))).toEqual(new Set([items.length]));

  expect(await app.client.shorts.deleteRequest({ requestId })).toBe(true);
  expect(await app.client.shorts.list({ limit: 50 })).toMatchObject({ items: [] });
});

test('scenes that do not fit their preset are explained and nothing is stored', async () => {
  await using app = await createTestApp();

  await expect(
    app.client.shorts.compose({
      title: 'Too long',
      style: 'bold',
      scenes: [{ scene: 'bold_claim', say: 'Listen.', claim: 'far too long '.repeat(40) }]
    })
  ).rejects.toThrow(/claim/);
  expect(await app.client.shorts.requests()).toEqual([]);
});

test('a script that would become too many shorts is refused', async () => {
  await using app = await createTestApp();

  await expect(
    app.client.shorts.compose({
      title: 'Every word',
      style: 'bold',
      scenes: Array.from({ length: 24 }, () => vocabulary)
    })
  ).rejects.toThrow(/at most 30/);
  expect((await app.client.shorts.list({ limit: 50 })).items).toEqual([]);
});

test('pictures that a script cannot show are refused and nothing is stored', async () => {
  await using app = await createTestApp();
  const { id: projectId } = await app.client.projects.create({ name: 'Mountains' });
  const add = async (name: string, bytes: Uint8Array<ArrayBuffer>) =>
    (await app.client.sources.create({ name, bytes, projectId })).id;
  const image = await add('valley.png', new Uint8Array(createCanvas(4, 4).toBuffer('image/png')));
  const text = await add('valley.txt', new TextEncoder().encode('A valley'));
  // The start of a TIFF file, which not every host can draw.
  const scan = await add('scan.tiff', new Uint8Array([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 0, 0]));
  const showing = (picture: number) => ({ ...scene('full_picture'), picture });

  for (const [pictures, shown, problem] of [
    [[], 1, /picture/],
    [[image], 2, /there is no picture 2/],
    [[text], 1, /Every picture must be/],
    [[scan], 1, /Every picture must be a JPEG/]
  ] as const)
    await expect(
      app.client.shorts.compose({
        title: 'Valleys',
        style: 'bold',
        pictures: [...pictures],
        scenes: [showing(shown)]
      })
    ).rejects.toThrow(problem);

  expect((await app.client.shorts.list({ limit: 50 })).items).toEqual([]);
});

test('the feed is read page by page, of every project or of one', async () => {
  await using app = await createTestApp();
  const { shorts, projects } = app.client;
  const input = { style: 'bold' as const, scenes: [scene('takeaway')] };
  const [biology, history] = [
    await projects.create({ name: 'Biology' }),
    await projects.create({ name: 'History' })
  ];

  await shorts.compose({ ...input, title: 'Cells', projectId: biology.id });
  await shorts.compose({ ...input, title: 'Rome', projectId: history.id });
  await shorts.compose({ ...input, title: 'Enzymes', projectId: biology.id });

  const titles: string[] = [];

  // One page too many is enough to show a feed that repeats itself.
  for (let before: ShortId | null | undefined; before !== null && titles.length < 4;) {
    const page = await shorts.list({ limit: 1, before });

    titles.push(...page.items.map(({ title }) => title));
    before = page.next;
  }

  expect(titles).toEqual(['Enzymes', 'Rome', 'Cells']);
  expect((await shorts.list({ limit: 50, projectId: biology.id })).items).toMatchObject([
    { title: 'Enzymes', projectId: biology.id },
    { title: 'Cells', projectId: biology.id }
  ]);
});

test('deleting the last short of a request deletes its video', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')]);

  expect((await app.client.shorts.storage()).bytes).toBeGreaterThan(0);
  expect(await app.client.shorts.delete({ id: short!.id })).toBe(true);
  expect(await app.client.shorts.storage()).toMatchObject({ bytes: 0 });
  await expect(app.client.shorts.get({ id: short!.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
});

test('deleting every short of a request at the same moment leaves no request behind', async () => {
  await using app = await createTestApp();
  const { requestId } = await app.client.shorts.compose({
    title: 'Words from the Alps',
    style: 'notebook',
    scenes: [vocabulary]
  });
  const { items } = await app.client.shorts.list({ limit: 50, requestId });

  expect(items.length).toBeGreaterThan(1);
  const service = app.get(ShortsService);

  await Promise.all(items.map(async ({ id }) => service.delete(id)));
  expect(await app.client.shorts.requests()).toEqual([]);
});

/** Makes a backup and opens the library inside it. */
async function openBackup<T>(app: TestApp, read: Parameters<typeof withSnapshot<T>>[1]) {
  const { id } = await app.client.system.createBackup({});
  const { sqlite } = await decodeArtifact(
    Uint8Array.fromBase64(await app.client.system.readBackup({ id }))
  );
  const copy = `${app.databasePath}.copy.sqlite`;

  await Bun.write(copy, sqlite);

  return { text: new TextDecoder().decode(sqlite), result: await withSnapshot(copy, read) };
}

test('a backup leaves shorts out, however much space they take, and the library keeps them', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')], 'Glaciers carve valleys');
  const largerThanAnyBackup = 70 * 1024 * 1024;
  const { id: projectId } = await app.client.projects.create({ name: 'Mountains' });
  const discarded = await app.client.shorts.compose({
    title: 'Discarded',
    style: 'bold',
    projectId,
    scenes: [scene('takeaway')]
  });

  await app.client.shorts.deleteRequest(discarded);

  await app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.run(sql`UPDATE short_videos SET video = zeroblob(${largerThanAnyBackup})`)
    );

  const { text } = await openBackup(app, ({ orm }) => {
    for (const table of ['short_requests', 'shorts', 'short_videos', 'short_discards'])
      expect(orm.get(sql.raw(`SELECT count(*) AS rows FROM ${table}`))).toEqual({ rows: 0n });
  });

  expect(text).not.toContain('Glaciers carve');
  expect(await app.client.shorts.get({ id: short!.id })).toMatchObject({ status: 'ready' });
});

test('the shorts of a deleted project stay on the device, and a backup says nothing of them', async () => {
  await using app = await createTestApp();
  const project = await app.client.projects.create({ name: 'Mountains' });

  await app.client.shorts.compose({
    title: 'Glaciers carve valleys',
    style: 'bold',
    projectId: project.id,
    scenes: [scene('takeaway')]
  });
  await settleShortVideos(app);
  expect(await app.client.projects.delete({ id: project.id })).toBe(true);

  const [short] = (await app.client.shorts.list({ limit: 50 })).items;

  expect(short).toMatchObject({ title: 'Glaciers carve valleys', status: 'ready' });
  expect(short!.projectId).toBeUndefined();

  const { text, result: traces } = await openBackup(app, ({ orm }) => [
    orm.get(sql`SELECT count(*) AS rows FROM workflow_events WHERE type = 'ShortRenderRequested'`),
    orm.get(sql`SELECT count(*) AS rows FROM workflow_instances WHERE workflow LIKE 'shorts.%'`)
  ]);

  expect(traces).toEqual([{ rows: 0n }, { rows: 0n }]);
  expect(text).not.toContain('Glaciers carve');
});

test('a deleted short leaves none of its words behind, in the library or a backup', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')], 'Glaciers carve valleys');

  expect(await app.client.shorts.delete({ id: short!.id })).toBe(true);

  const { text } = await openBackup(app, () => undefined);

  expect(text).not.toContain('Glaciers carve');

  const kept = await app.get(DatabaseService).transaction([], (tx) =>
    tx.all(sql`SELECT payload AS words FROM workflow_events UNION ALL
        SELECT input FROM workflow_instances UNION ALL SELECT entry FROM workflow_journal`)
  );

  expect(
    JSON.stringify(kept, (_, value) => (typeof value === 'bigint' ? null : value))
  ).not.toMatch(/Glaciers carve|"scenes"|"pages"/);
});
