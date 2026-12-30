import { createCanvas } from '@napi-rs/canvas';
import { expect, it } from 'vite-plus/test';

import { layoutProblems } from '#test/short-layout';
import { exampleScenes, fullestScenes, oddScenes, sparsestScenes } from '#test/short-scenes';

import { FRAME } from '../../../drawing/support/canvas.ts';
import type { Picture } from '../../../drawing/support/canvas.ts';
import { captionLines, drawCaption } from '../../../drawing/support/captions.ts';
import { Stage } from '../../../drawing/support/stage.ts';
import { styles } from '../../../drawing/support/style.ts';
import { createTimeline, drawFrame } from '../../../drawing/support/timeline.ts';
import type { Timeline } from '../../../drawing/support/timeline.ts';
import { shortStyles } from '../../../entities/short-style.entity.ts';
import type { ShortStyle } from '../../../entities/short-style.entity.ts';
import type { ShortLanguage } from '../../../entities/short.entity.ts';
import { pagesOf } from '../../../scenes/support/pages.ts';
import { drawScene, scenePresets, sceneSchema } from '../../../scenes/support/scenes.ts';
import type { Scene } from '../../../scenes/support/scenes.ts';
import { openCanvas } from './canvas.ts';

/** Striped, so that a picture that moves looks different. */
const picture = (width: number, height: number): Picture => {
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');

  for (let left = 0; left < width; left += 40) context.fillRect(left, 0, 20, height);

  return { image: canvas as unknown as CanvasImageSource, width, height };
};

const pictures = [picture(900, 600), picture(600, 800)];

const chapter: Scene = {
  scene: 'chapter',
  say: 'Part 10 of 12.',
  series: 'The causes of the First World War, one country after the other',
  part: 10,
  parts: 12
};

const sets = {
  English: exampleScenes.en,
  Italian: exampleScenes.it,
  'as much text as allowed': [...fullestScenes(), chapter],
  'as little text as allowed': sparsestScenes(),
  'in long words and scripts without spaces': oddScenes()
};

const cases = shortStyles.flatMap((style) =>
  Object.entries(sets).map(([name, scenes]) => ({ style, name, scenes }))
);

it('has an example of every preset, as a writer could give it', () => {
  for (const scenes of [exampleScenes.en, exampleScenes.it, fullestScenes(), oddScenes()]) {
    expect(scenes.map(({ scene }) => scene)).toEqual(Object.keys(scenePresets));
    expect(scenes.map((scene) => sceneSchema.safeParse(scene).error)).toEqual(
      scenes.map(() => undefined)
    );
  }
});

it.each(cases)('lays out every scene readably in $style, $name', ({ style, scenes }) => {
  const { context } = openCanvas();
  const whole = createTimeline(style, pagesOf(scenes));
  const problems = whole.pages.flatMap((page) => {
    const timeline = { ...whole, pages: [{ ...page, start: 0 }], duration: page.duration };
    const { placed } = drawFrame(context, timeline, page.duration - 0.1, pictures);

    return layoutProblems(placed).map((problem) => `${page.scene.scene}: ${problem}`);
  });

  expect(problems).toEqual([]);
});

/** The pixels of a scene by itself: no backdrop, captions or progress, which move in every scene. */
const pixelsOf = (
  { canvas, context }: ReturnType<typeof openCanvas>,
  style: ShortStyle,
  page: Timeline['pages'][number],
  time: number
) => {
  const { duration, beats, opening, first, total } = page;
  const moment = { time, duration, cues: beats.slice(opening), index: 1, first, total };
  const stage = new Stage(context, styles[style], moment, 'english', pictures);

  [context.fillStyle] = stage.ground.sky;
  context.fillRect(0, 0, FRAME.width, FRAME.height);
  drawScene(stage, page.scene);

  return new Uint32Array(new Uint8Array(canvas.data()).buffer);
};

const changed = (before: Uint32Array, after: Uint32Array) => {
  let count = 0;

  for (let at = 0; at < before.length; at++) if (before[at] !== after[at]) count++;

  return count;
};

it.each(shortStyles)('keeps every scene moving once all of it is there, in %s', (style) => {
  const opened = openCanvas();
  const { pages } = createTimeline(style, pagesOf([...exampleScenes.en, chapter]));
  const still = pages.flatMap((page) => {
    // Hand-drawn lines wobble through three drawings, each a quarter of a second long. These moments
    // all share the same one, so they differ only in what the scene itself moves.
    const arrived = Math.ceil(page.duration / 0.75) * 0.75 + 0.02;
    const [first, ...later] = [0, 0.9, 1.6].map((wait) =>
      pixelsOf(opened, style, page, arrived + wait)
    );
    const moved = Math.max(...later.map((pixels) => changed(first!, pixels)));

    return moved < 300 ? [`${page.scene.scene}: ${moved} pixels`] : [];
  });

  expect(still).toEqual([]);
});

it.each(shortStyles)('draws nothing of the arrow to an effect before it grows, in %s', (style) => {
  const scenes = exampleScenes.en.filter(({ scene }) => scene === 'cause_effect');
  const { pages } = createTimeline(style, pagesOf(scenes));
  const pixels = pixelsOf(openCanvas(), style, pages[0]!, 0.25);
  // Where the arrow starts, between the words of the cause and those of the effect.
  const gap = pixels.subarray(410 * FRAME.width, 590 * FRAME.width);

  expect(new Set(gap).size).toBe(1);
});

it('draws a scene of the smallest kind from its first moment to its last', () => {
  const { context } = openCanvas();
  const timeline = createTimeline('notebook', pagesOf(sparsestScenes()));
  const moments = timeline.pages.flatMap(({ start, duration }) =>
    [0, 0.5, 0.99].map((share) => start + duration * share)
  );
  const nowhere = moments.flatMap((time) =>
    drawFrame(context, timeline, time, pictures).placed.filter(
      ({ box }) => !Object.values(box).every(Number.isFinite)
    )
  );

  expect(nowhere).toEqual([]);
});

// Laying out every scene, one by one, already covers the first ground.
it.each([1, 2])('tells words from ground %i of storybook', (ground) => {
  const { context } = openCanvas();
  const whole = createTimeline('storybook', pagesOf(exampleScenes.en));
  const problems = whole.pages.flatMap((page) => {
    // The ground follows from the place of a scene in the short.
    const pages = Array.from({ length: ground + 1 }, (_, at) => ({
      ...page,
      start: at * page.duration
    }));
    const time = (ground + 1) * page.duration - 0.1;
    const { placed } = drawFrame(context, { ...whole, pages, duration: time }, time, pictures);

    return layoutProblems(placed)
      .filter((problem) => problem.includes('is hard to tell from'))
      .map((problem) => `${page.scene.scene}: ${problem}`);
  });

  expect(problems).toEqual([]);
});

it.each(shortStyles)('keeps the captions of %s inside the frame', (style) => {
  const { context } = openCanvas();
  const plates: { left: number; right: number }[] = [];
  const line = `${'Donaudampfschifffahrtsgesellschaft'.repeat(3)} 植物は光合成によって糖を作り出しています`;
  const captions = captionLines(line, 0, 4);

  context.roundRect = (x, _y, width) => plates.push({ left: x, right: x + width });

  for (const { start } of captions) drawCaption(context, styles[style], captions, start);

  expect(plates).toHaveLength(captions.length);

  for (const { left, right } of plates) {
    expect(left).toBeGreaterThan(0);
    expect(right).toBeLessThan(FRAME.width);
  }
});

it.each([
  ['notebook', 'chalkboard'],
  ['chalkboard', 'notebook']
] as const)('draws %s the same after a short in %s', (style, other) => {
  const pages = pagesOf(exampleScenes.en.slice(0, 2));
  const drawn = (as: ShortStyle) => {
    const { canvas, context } = openCanvas();

    drawFrame(context, createTimeline(as, pages), 1, pictures);

    return Bun.hash(canvas.data());
  };
  const before = drawn(style);

  drawn(other);

  expect(drawn(style)).toBe(before);
});

/** The words a scene shows at its end. */
const wordsOf = (scene: Scene, language: ShortLanguage) => {
  const timeline = createTimeline('bold', pagesOf([scene], language), undefined, language);

  return drawFrame(openCanvas().context, timeline, timeline.duration - 0.1, []).placed.map(
    ({ text }) => text
  );
};

it('writes the numbers of a chart in the language of the short', () => {
  const chart = sceneSchema.parse({
    scene: 'bars',
    say: 'Look.',
    title: 'Water',
    bars: [
      { name: 'A', value: 12.5 },
      { name: 'B', value: 0.25 }
    ]
  });

  expect(wordsOf(chart, 'english')).toEqual(expect.arrayContaining(['12.5', '0.25']));
  expect(wordsOf(chart, 'italian')).toEqual(expect.arrayContaining(['12,5', '0,25']));
});

it.each(shortStyles)('keeps the amounts of a line apart in %s, wherever its peak is', (style) => {
  const values = [1, 1.2, 1.1, 1.4, 1.8, 2.2, 2.1, 2.6, 3.1, 4.4, 4.6, 4.4];
  const charts = [values, values.toReversed(), values.map((value) => -value), [5, 1, 5], [1, 5, 2]];
  const scenes = charts.map((amounts): Scene => ({
    scene: 'line_chart',
    say: 'It keeps growing.',
    title: 'Growth',
    points: amounts.map((amount, index) => ({
      label: `Day ${index}`,
      value: amount * 1_000_000
    }))
  }));
  const timeline = createTimeline(style, pagesOf(scenes));
  const { context } = openCanvas();
  const problems = timeline.pages.flatMap(({ start, duration }) =>
    layoutProblems(drawFrame(context, timeline, start + duration - 0.1, pictures).placed)
  );

  expect(problems).toEqual([]);
});

it('lets the words of an illustration stand alone when there is no such drawing', () => {
  const illustrated = (symbol: string) =>
    sceneSchema.parse({ scene: 'illustration', say: 'Look.', name: 'Ion', symbol });
  const kinds = (scene: Scene) =>
    drawFrame(openCanvas().context, createTimeline('bold', pagesOf([scene])), 3, []).placed.map(
      ({ kind }) => kind
    );

  expect(kinds(illustrated('leaf'))).toContain('symbol');
  expect(kinds(illustrated('magnetic field'))).toEqual(['surface', 'words']);
});

it('draws the same moment the same way, in any order', () => {
  const timeline = createTimeline('storybook', pagesOf(exampleScenes.en.slice(0, 4)));
  const drawnAt = (canvas: ReturnType<typeof openCanvas>, time: number) => {
    drawFrame(canvas.context, timeline, time, pictures);

    return Bun.hash(canvas.canvas.data());
  };
  const used = openCanvas();

  drawnAt(used, 9);

  expect(drawnAt(used, 1)).toBe(drawnAt(openCanvas(), 1));
  expect(drawnAt(used, 1)).not.toBe(drawnAt(used, 1.5));
});
