import { test } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('shorts cannot branch on the name of a kind', async ({ expect, assert }) => {
  const diagnostics = await lintRule(
    { assert },
    'strategy-dispatch',
    {
      'packages/server/src/shorts/support/sequence.ts': `export const tour = (sequence: string) => sequence === 'picture_tour';`,
      'packages/server/src/shorts/support/scene.ts': `export const asks = (page: any) => 'quick_quiz' !== page.scene.scene;`,
      'packages/server/src/shorts/drawing/support/optional.ts': `export const paper = (stage: any) => stage?.style === 'storybook';`,
      'packages/server/src/shorts/drawing/support/technique.ts': `export const chalk = (style: any) => style.technique instanceof ChalkTechnique;`,
      'packages/client/src/features/shorts/label.ts': `export function label(slide: any) { switch (slide.kind) { case 'short': return 1; default: return 2; } }`,
      'packages/client/src/features/shorts/shape.ts': `export const about = (slide: any) => 'short' in slide;`
    },
    true
  );

  expect(diagnostics).toHaveLength(6);
});

test('looking a kind up, other comparisons and other features are left alone', async ({
  expect,
  assert
}) => {
  expect(
    await lintRule(
      { assert },
      'strategy-dispatch',
      {
        'packages/server/src/shorts/support/lookup.ts': `export const pictured = (sequence: string) => sequences[sequence].needsPictures === true;`,
        'packages/server/src/shorts/support/missing.ts': `export const planned = (sequence?: string) => sequence !== undefined;`,
        'packages/server/src/shorts/support/sound.ts': `export const voiced = (sound: object) => 'sound' in sound;`,
        'packages/server/src/shorts/support/source.ts': `export const image = (source: any) => source.kind === 'image';`,
        'packages/server/src/shorts/support/scene.spec.ts': `export const quiz = (scene: any) => scene.scene === 'quick_quiz';`,
        'packages/client/src/features/notes/kind.ts': `export const text = (block: any) => block.kind === 'text';`
      },
      true
    )
  ).toStrictEqual([]);
});
