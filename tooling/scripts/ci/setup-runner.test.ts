import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { aptPackages, buildPackages, unoptimizedDependencies } from './setup-runner';

test('runner packages stay a subset of the devcontainer packages', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const devcontainer = (
    await Bun.file(new URL('../setup/apt-packages.txt', import.meta.url)).text()
  ).split('\n');

  assert.deepEqual(
    buildPackages.filter((name) => !devcontainer.includes(name)),
    []
  );
});

test('workflows add their own packages after the build set', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.deepEqual(aptPackages(' xvfb  xauth ').slice(-2), ['xvfb', 'xauth']);
  assert.deepEqual(aptPackages(''), buildPackages);
});

test('the dependency profile is valid Cargo TOML', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.deepEqual(Bun.TOML.parse(unoptimizedDependencies), {
    profile: { dev: { package: { '*': { 'opt-level': 0 } } } }
  });
});
