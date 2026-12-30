import { createCanvas } from '@napi-rs/canvas';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import type { ShortId } from '#api/ids';
import { OutboxDispatcher } from '#core/outbox';
import { settleShortVideos } from '#test/shorts';

import type { ComposeShortInput } from '../dto/shorts.dto.ts';
import { ShortRenderer } from '../rendering/support/short-renderer.ts';
import type { RenderedShort, ShortRecipe } from '../rendering/support/short-renderer.ts';

const takeaway = { scene: 'takeaway', say: 'Cells need energy.', takeaway: 'Eat to move' };

const words = (count: number) => ({
  scene: 'vocabulary',
  say: 'Say each one out loud.',
  title: 'Words from the Alps',
  words: Array.from({ length: count }, (_, index) => ({
    word: `Word ${index + 1}`,
    meaning: `What word ${index + 1} means in the mountains`
  }))
});

const picture = (number: number) => ({
  scene: 'full_picture',
  say: 'Look at this.',
  picture: number,
  title: 'A valley'
});

const png = new Uint8Array(createCanvas(40, 40).toBuffer('image/png'));

const refused = () => Promise.reject(new StudyError('invalid_input', 'Nothing can be drawn'));

/** Stands in for drawing: a "video" is the name of its style, and a test may replace `render`. */
class ScriptedRenderer extends ShortRenderer {
  readonly recipes: ShortRecipe[] = [];

  override stalledAfterMs = 60_000;

  available = async () => true;

  render = this.finish.bind(this);

  async finish(recipe: ShortRecipe, _cancellation: AbortSignal): Promise<RenderedShort> {
    this.recipes.push(recipe);

    return { video: new TextEncoder().encode(recipe.timeline.style), poster: new Uint8Array([1]) };
  }
}

async function open() {
  const renderer = new ScriptedRenderer();
  const app = await createTestApp({
    configure: (builder) => {
      builder.overrideProvider(ShortRenderer).useValue(renderer);
    }
  });

  onTestFinished(() => app.close());

  return { app, renderer };
}

async function compose(app: TestApp, input: Partial<ComposeShortInput> = {}): Promise<ShortId> {
  const { requestId } = await app.client.shorts.compose({
    title: 'Why cells need energy',
    style: 'bold',
    scenes: [takeaway],
    ...input
  });

  return (await app.client.shorts.list({ limit: 1, requestId })).items[0]!.id;
}

const videoOf = async (app: TestApp, id: ShortId) =>
  new TextDecoder().decode(await app.client.shorts.video({ id }));

test('a short that could not be drawn says why, and can be drawn again', async () => {
  const { app, renderer } = await open();

  renderer.render = refused;
  const id = await compose(app);

  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id })).toMatchObject({
    status: 'failed',
    errorKind: 'invalid_input',
    durationMs: null
  });
  await expect(app.client.shorts.video({ id })).rejects.toThrow();

  renderer.render = renderer.finish;
  await app.client.shorts.redraw({ id, style: 'bold' });
  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id })).toMatchObject({ status: 'ready', errorKind: null });
});

test('a short keeps its video while it is drawn again, and when that fails', async () => {
  const { app, renderer } = await open();
  const id = await compose(app);

  await settleShortVideos(app);
  const before = await app.client.shorts.get({ id });

  const watched = Promise.withResolvers<void>();

  renderer.render = async () => watched.promise.then(refused);
  await app.client.shorts.redraw({ id, style: 'chalkboard' });
  expect(await app.client.shorts.get({ id })).toMatchObject({
    status: 'rendering',
    style: 'chalkboard',
    durationMs: before.durationMs
  });
  expect(await videoOf(app, id)).toBe('bold');

  watched.resolve();
  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id })).toEqual({ ...before, errorKind: 'invalid_input' });
  expect(await videoOf(app, id)).toBe('bold');
});

test('asking for another style stops the drawing under way', async () => {
  const { app, renderer } = await open();
  const drawing = Promise.withResolvers<AbortSignal>();
  const finished = Promise.withResolvers<void>();

  // Finishes even after it was stopped, as a renderer that notices too late would.
  renderer.render = async (recipe, cancellation) => {
    drawing.resolve(cancellation);
    await finished.promise;

    return renderer.finish(recipe, cancellation);
  };
  const id = await compose(app);

  await app.get(OutboxDispatcher).dispatch();
  const cancellation = await drawing.promise;

  renderer.render = renderer.finish;
  await app.client.shorts.redraw({ id, style: 'chalkboard' });
  expect(cancellation.aborted).toBe(true);

  finished.resolve();
  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id })).toMatchObject({
    status: 'ready',
    style: 'chalkboard',
    errorKind: null
  });
  expect(await videoOf(app, id)).toBe('chalkboard');
});

test('a drawing that hangs is given up, and the next short is drawn', async () => {
  const { app, renderer } = await open();
  const stopped: AbortSignal[] = [];

  renderer.stalledAfterMs = 20;
  // Never answers, not even when it is stopped.
  renderer.render = async (_recipe, cancellation) => {
    stopped.push(cancellation);

    return Promise.withResolvers<never>().promise;
  };
  const hung = await compose(app);

  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id: hung })).toMatchObject({
    status: 'failed',
    errorKind: 'transient'
  });
  expect(stopped.every(({ aborted }) => aborted)).toBe(true);

  renderer.stalledAfterMs = 60_000;
  renderer.render = renderer.finish;
  const next = await compose(app);

  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id: next })).toMatchObject({ status: 'ready' });
});

test('the parts of a series are drawn in the order to watch them', async () => {
  const { app, renderer } = await open();

  await compose(app, { scenes: [words(50)] });
  await settleShortVideos(app);

  const drawn = renderer.recipes.map(({ timeline }) => JSON.stringify(timeline.pages));
  const places = drawn.map((pages) => /Word (\d+)"/.exec(pages)?.[1]).map(Number);

  expect(places.length).toBeGreaterThan(1);
  expect(places).toEqual(places.toSorted((one, other) => one - other));
});

test('a video needs only the pictures its scenes show', async () => {
  const { app, renderer } = await open();
  const { id: projectId } = await app.client.projects.create({ name: 'Mountains' });
  const add = async (name: string) =>
    (await app.client.sources.create({ name, bytes: png, projectId })).id;
  const pictures = [await add('unused.png'), await add('valley.png')];
  const id = await compose(app, { scenes: [picture(2)], pictures });

  await app.client.sources.delete({ id: pictures[0]! });
  await settleShortVideos(app);

  expect(await app.client.shorts.get({ id })).toMatchObject({ status: 'ready' });
  expect(renderer.recipes[0]!.pictures).toEqual([undefined, png]);

  await app.client.sources.delete({ id: pictures[1]! });
  await app.client.shorts.redraw({ id, style: 'chalkboard' });
  await settleShortVideos(app);
  expect(await app.client.shorts.get({ id })).toMatchObject({
    status: 'ready',
    style: 'bold',
    errorKind: 'not_found'
  });
});
