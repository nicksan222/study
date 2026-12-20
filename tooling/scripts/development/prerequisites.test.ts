import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { cargoDenyDigests, cargoDenyRelease, checks, pinnedVersion } from './prerequisites';

const miseToml = await Bun.file(new URL('../../../mise.toml', import.meta.url)).text();

test('every downloadable platform has a digest for the pinned cargo-deny', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const version = pinnedVersion(miseToml, 'cargo-deny');

  for (const [platform, arch] of [
    ['linux', 'x64'],
    ['linux', 'arm64'],
    ['darwin', 'x64'],
    ['darwin', 'arm64']
  ] as const) {
    const release = cargoDenyRelease(version, platform, arch);

    assert.match(release?.url ?? '', new RegExp(`/download/${version}/cargo-deny-${version}-`));
    assert.match(release?.sha256 ?? '', /^[0-9a-f]{64}$/);
  }

  assert.ok(
    Object.keys(cargoDenyDigests).every((key) => key.startsWith(`${version}/`)),
    'digests of other versions are stale'
  );
});

test('platforms without a release archive fall back to cargo install', ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  assert.equal(cargoDenyRelease('0.20.2', 'win32', 'x64'), undefined);
  assert.equal(cargoDenyRelease('9.9.9', 'linux', 'x64')?.sha256, undefined);
});

test('the preflight names the pinned cargo-deny and keeps Docker optional', ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const list = checks(miseToml);

  assert.ok(
    list.some((check) => check.name === `cargo-deny ${pinnedVersion(miseToml, 'cargo-deny')}`)
  );
  assert.deepEqual(
    list.filter((check) => check.optional).map((check) => check.name),
    ['Docker daemon']
  );
  assert.throws(() => pinnedVersion('[tools]\n', 'cargo-deny'), /pins no cargo-deny/);
});
