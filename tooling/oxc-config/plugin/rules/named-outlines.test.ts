import { test } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('shorts cannot spell out path data', async ({ expect, assert }) => {
  const diagnostics = await lintRule(
    { assert },
    'named-outlines',
    {
      'packages/server/src/shorts/drawing/strategies/leaf.ts': `export const leaf = 'M0 0Q-60 -60 -150 -20Z';`,
      'packages/server/src/shorts/scenes/support/line.ts':
        'export const line = (x: number, y: number) => `M${x} ${y}L${x + 10} ${y}`;',
      'packages/server/src/shorts/scenes/support/hook.ts':
        'export const hook = (bow: number, x: number) => `A${bow} ${bow} 0 1 1 ${x} 0`;'
    },
    true
  );

  expect(diagnostics).toHaveLength(3);
});

test('words, numbers, tests, other features and the outline helpers are left alone', async ({
  expect,
  assert
}) => {
  expect(
    await lintRule(
      { assert },
      'named-outlines',
      {
        'packages/server/src/shorts/drawing/support/outline.ts': `export const dot = 'M0 0L0 0';`,
        'packages/server/src/shorts/drawing/support/outline.spec.ts': `export const dot = 'M0 0L0 0';`,
        'packages/server/src/shorts/support/words.ts':
          'export const words = [`Slide ${1} of ${2}`, "Moon 11 landed", "1969", `${1} ${2}`];',
        'packages/client/src/features/shorts/icon.ts': `export const icon = 'M0 0L4 4';`
      },
      true
    )
  ).toStrictEqual([]);
});
