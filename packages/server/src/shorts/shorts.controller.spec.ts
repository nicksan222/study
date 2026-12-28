import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';
import { expect, test } from 'vite-plus/test';

import { DatabaseService, decodeArtifact } from '#core/database';
import { withSnapshot } from '#core/database/bun';
import { narratedLineSeconds, ScriptedNarrator, serveVoice } from '#test/narrator';
import { exampleScenes } from '#test/short-scenes';
import { settleShortVideos } from '#test/shorts';

import type { ComposeShortInput } from './dto/shorts.dto.ts';

type LooseScene = ComposeShortInput['scenes'][number];

const scene = (name: string): LooseScene =>
  exampleScenes.en.find((example) => example.scene === name) as LooseScene;

/** Fifty words to learn: far more than one short can hold. */
const vocabulary: LooseScene = {
  scene: 'vocabulary',
  say: 'Say each one out loud.',
  title: 'Words from the Alps',
  words: Array.from({ length: 50 }, (_, index) => ({
    word: `Word ${index + 1}`,
    meaning: `What word ${index + 1} means in the mountains`
  }))
};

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
  const [short] = await compose(app, [scene('big_question'), scene('takeaway')]);

  expect(short).toMatchObject({ status: 'ready', part: 1, parts: 1, voiced: false, seen: false });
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
  const [short] = await compose(app, [scene('big_question'), scene('steps'), scene('takeaway')]);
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

test('deleting the last short of a request frees its space', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')]);

  expect(await app.client.shorts.delete({ id: short!.id })).toBe(true);
  expect(await app.client.shorts.storage()).toMatchObject({ bytes: 0 });
  await expect(app.client.shorts.get({ id: short!.id })).rejects.toThrow(
    expect.objectContaining({ kind: 'not_found' })
  );
});

test('a backup leaves shorts out, however much space they take, and the library keeps them', async () => {
  await using app = await createTestApp();
  const [short] = await compose(app, [scene('takeaway')], 'Glaciers carve valleys');
  const largerThanAnyBackup = 70 * 1024 * 1024;

  await app
    .get(DatabaseService)
    .transaction([], (tx) =>
      tx.run(sql`UPDATE short_videos SET video = zeroblob(${largerThanAnyBackup})`)
    );

  const { id } = await app.client.system.createBackup({});
  const { sqlite } = await decodeArtifact(
    Uint8Array.fromBase64(await app.client.system.readBackup({ id }))
  );
  const copy = `${app.databasePath}.copy.sqlite`;

  await Bun.write(copy, sqlite);
  await withSnapshot(copy, ({ orm }) => {
    for (const table of ['short_requests', 'shorts', 'short_videos'])
      expect(orm.get(sql.raw(`SELECT count(*) AS rows FROM ${table}`))).toEqual({ rows: 0n });
  });
  expect(new TextDecoder().decode(sqlite)).not.toContain('Glaciers carve');
  expect(await app.client.shorts.get({ id: short!.id })).toMatchObject({ status: 'ready' });
});
