import image from 'playwright-core/lib/utilsBundle';
import { test } from 'vite-plus/test';

import { withinTolerance } from './screenshot-comparison.ts';

const { PNG } = image;

/** A white capture whose first `changed` pixels are black. */
function capture(changed: number, compression = 9) {
  const png = new PNG({ width: 100, height: 100 });

  png.data.fill(0xff);

  for (let pixel = 0; pixel < changed; pixel++) png.data.fill(0, pixel * 4, pixel * 4 + 3);

  return PNG.sync.write(png, { deflateLevel: compression });
}

test.for([
  { name: 'the same bytes', changed: 0, compression: 9, matches: true },
  { name: 'the same pixels in other bytes', changed: 0, compression: 0, matches: true },
  { name: 'rasterization drift', changed: 1, compression: 9, matches: true },
  { name: 'a changed control', changed: 40, compression: 9, matches: false }
])('$name within tolerance: $matches', ({ changed, compression, matches }, { expect }) => {
  const actual = capture(changed, compression);

  expect(withinTolerance(actual, capture(0))).toBe(matches);
});
