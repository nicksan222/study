import { createCanvas } from '@napi-rs/canvas';
import { expect, it } from 'vite-plus/test';

import { layoutProblems } from '#test/short-layout';
import { exampleScenes, fullestScenes, sparsestScenes } from '#test/short-scenes';

import type { Picture } from '../../../drawing/support/canvas.ts';
import { createTimeline, drawFrame } from '../../../drawing/support/timeline.ts';
import { shortStyles } from '../../../entities/short-style.entity.ts';
import { pagesOf } from '../../../scenes/support/pages.ts';
import { scenePresets, sceneSchema } from '../../../scenes/support/scenes.ts';
import type { Scene } from '../../../scenes/support/scenes.ts';
import { openCanvas } from './canvas.ts';

const picture = (width: number, height: number): Picture => ({
  image: createCanvas(width, height) as unknown as CanvasImageSource,
  width,
  height
});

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
  'as little text as allowed': sparsestScenes()
};

const cases = shortStyles.flatMap((style) =>
  Object.entries(sets).map(([name, scenes]) => ({ style, name, scenes }))
);

it('has an example of every preset, as a writer could give it', () => {
  for (const scenes of [exampleScenes.en, exampleScenes.it, fullestScenes()]) {
    expect(scenes.map(({ scene }) => scene)).toEqual(Object.keys(scenePresets));
    expect(scenes.map((scene) => sceneSchema.safeParse(scene).error)).toEqual(
      scenes.map(() => undefined)
    );
  }
});

it.each(cases)('lays out every scene readably in $style, $name', ({ style, scenes }) => {
  const { context } = openCanvas();
  const { pages } = createTimeline(style, pagesOf(scenes));
  const problems = pages.flatMap((page) => {
    const timeline = { style, pages: [{ ...page, start: 0 }], duration: page.duration };
    const { placed } = drawFrame(context, timeline, page.duration - 0.1, pictures);

    return layoutProblems(placed).map((problem) => `${page.scene.scene}: ${problem}`);
  });

  expect(problems).toEqual([]);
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
