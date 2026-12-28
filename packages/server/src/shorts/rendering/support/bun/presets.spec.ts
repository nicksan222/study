import { createCanvas } from '@napi-rs/canvas';
import { expect, it } from 'vite-plus/test';

import { exampleScenes, fullestScenes } from '#test/short-scenes';

import { SMALLEST_TEXT } from '../../../drawing/support/canvas.ts';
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
  'as much text as allowed': [...fullestScenes(), chapter]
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

it.each(cases)('keeps every scene readable in $style, $name', ({ style, scenes }) => {
  const { context } = openCanvas();
  const unreadable = scenes.flatMap((scene) =>
    createTimeline(style, pagesOf([scene])).pages.flatMap((page) => {
      const timeline = { style, pages: [{ ...page, start: 0 }], duration: page.duration };
      const { smallestText } = drawFrame(context, timeline, page.duration - 0.1, pictures);

      return smallestText < SMALLEST_TEXT ? [`${scene.scene}: ${smallestText}`] : [];
    })
  );

  expect(unreadable).toEqual([]);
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
