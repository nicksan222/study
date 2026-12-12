import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { journeyCommand } from './desktop-journey';

test.for([
  [
    'linux',
    [
      'xvfb-run',
      '-a',
      'dbus-run-session',
      '--',
      'bun',
      'run',
      '--cwd',
      'packages/client',
      'e2e:desktop',
      '/repo/target/devcontainer/release/study'
    ]
  ],
  [
    'darwin',
    [
      'bun',
      'run',
      '--cwd',
      'packages/client',
      'e2e:desktop',
      '/repo/target/devcontainer/release/study'
    ]
  ]
] as const)(
  'the %s journey drives the release build',
  ([platform, command], { assert: assertions }) => {
    const assert: UnitAssert = assertions;

    assert.deepEqual(journeyCommand(platform, '/repo'), command);
  }
);

test('the Windows journey drives the release executable', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.match(journeyCommand('win32', '/repo').at(-1)!, /study\.exe$/);
});
