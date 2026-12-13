import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { appendCommandFile, keyValueLines } from './actions';

test('command files receive one line per value and refuse multi-line values', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  assert.equal(keyValueLines({ version: '1.2.3', tag: 'v1.2.3' }), 'version=1.2.3\ntag=v1.2.3\n');
  assert.throws(() => keyValueLines({ tag: 'v1\nversion=evil' }), 'tag must be a single line');
});

test('command files are appended to, not replaced', async ({
  temporaryDirectory,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  await using directory = await temporaryDirectory();
  const path = `${directory.path}/output`;

  await appendCommandFile(path, 'first=1\n');
  await appendCommandFile(path, 'second=2\n');

  assert.equal(await Bun.file(path).text(), 'first=1\nsecond=2\n');
});
