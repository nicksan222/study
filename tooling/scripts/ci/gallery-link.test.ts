import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { galleryLink } from './gallery-link';

test('the job summary links the gallery artifact', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.equal(
    galleryLink('https://github.com/o/r/actions/runs/1/artifacts/2'),
    '[Download the Materials gallery](https://github.com/o/r/actions/runs/1/artifacts/2). Unzip and open index.html.\n'
  );
});
