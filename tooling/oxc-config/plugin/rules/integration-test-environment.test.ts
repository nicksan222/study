import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles } from '../test/utils.ts';

const directory = 'tooling/testing/integrations';

const implementations = 'packages/server/src/integrations';

function fixture(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    [`${implementations}/support/provider-registry.ts`]: 'export const providers = [];',
    [`${implementations}/providers/obsidian/support/adapter.ts`]: 'export const provider = {};',
    [`${directory}/providers.json`]: JSON.stringify({
      obsidian: { executable: '/opt/obsidian/obsidian' }
    }),
    [`${directory}/providers/obsidian/import.integration.test.ts`]: 'export {};',
    [`${directory}/Dockerfile`]:
      'FROM node AS integration-obsidian\nFROM node AS integrations\nCOPY --from=integration-obsidian /opt/obsidian /opt/obsidian\n',
    ...overrides
  };
}

test('integration providers require tests and an installation in the shared image', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  expect(await lintFiles({ assert }, fixture(), 'integration-test-environment', true)).toHaveLength(
    0
  );
  const diagnostics = await lintFiles(
    { assert },
    fixture({
      [`${implementations}/providers/next/support/adapter.ts`]: 'export const provider = {};',
      [`${directory}/Dockerfile`]: 'FROM node AS integrations\n'
    }),
    'integration-test-environment',
    true
  );

  expect(diagnostics.map((item) => item.message)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('Provider next must have'),
      expect.stringContaining('Install obsidian in stage')
    ])
  );
});

test('the shared runtime may inherit an installed provider stage', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const files = fixture({
    [`${directory}/Dockerfile`]:
      'FROM node AS integration-obsidian\nFROM integration-obsidian AS integrations\n'
  });

  expect(await lintFiles({ assert }, files, 'integration-test-environment', true)).toEqual([]);
});

test('provider tests cannot create a separate Docker runtime', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    fixture({
      [`${directory}/providers/obsidian/import.integration.test.ts`]:
        "Bun.spawn(['docker', 'run', 'other']);",
      [`${directory}/environment.ts`]: "Bun.spawn(['docker', 'run', 'shared']);"
    }),
    'integration-test-environment',
    true
  );

  expect(diagnostics).toHaveLength(1);
  expect(diagnostics[0]?.message).toContain('Only testing/integrations/environment.ts');
});

test('integration fixtures reject invalid installation paths and private Dockerfiles', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    fixture({
      [`${directory}/providers.json`]: JSON.stringify({
        obsidian: { executable: '/usr/bin/obsidian' }
      }),
      [`${directory}/providers/obsidian/Dockerfile`]: 'FROM node',
      [`${directory}/providers/obsidian/import.integration.test.ts`]: 'export {};'
    }),
    'integration-test-environment',
    true
  );

  expect(diagnostics.map((item) => item.message)).toEqual(
    expect.arrayContaining([
      expect.stringContaining('provider-specific Dockerfiles are forbidden'),
      expect.stringContaining('needs an executable installed below /opt/obsidian/')
    ])
  );
});

test.for([
  "const docker = (_args: string[]) => {}; docker(['build', '--file', 'private/Dockerfile']);",
  "Bun.spawn(['docker', 'build', '--file', 'private/Dockerfile', '.']);",
  "Bun.spawn({cmd: ['docker', 'build', '--file', 'private/Dockerfile', '.']});"
])(
  'the shared container builder cannot drift to a different Dockerfile: %s',
  async (source, { expect, assert: assertions }) => {
    const assert: UnitAssert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      fixture({
        [`${directory}/environment.ts`]: source
      }),
      'integration-test-environment',
      true
    );

    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]?.message).toContain('tooling/testing/integrations/Dockerfile');
  }
);

test('every provider must have discoverable integration tests', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const files = fixture();

  delete files[`${directory}/providers/obsidian/import.integration.test.ts`];
  const diagnostics = await lintFiles({ assert }, files, 'integration-test-environment', true);

  expect(diagnostics.map((item) => item.message)).toContain(
    'Provider obsidian needs ordinary *.integration.test.ts files.'
  );
});

test.for([
  "Bun.spawn({ cmd: ['docker', 'run', 'other'] });",
  "const command = ['docker', 'run', 'other']; Bun.spawn(command);",
  'Bun.$`docker run other`;'
])(
  'provider tests cannot bypass shared setup with %s',
  async (source, { expect, assert: assertions }) => {
    const assert: UnitAssert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      fixture({
        [`${directory}/providers/obsidian/import.integration.test.ts`]: source
      }),
      'integration-test-environment',
      true
    );

    expect(diagnostics.map((item) => item.message)).toContain(
      'Only testing/integrations/environment.ts may launch Docker; use the shared integration environment.'
    );
  }
);

test('Docker command data and ordinary templates are not process launches', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    fixture({
      [`${directory}/providers/obsidian/import.integration.test.ts`]:
        "expect(['docker', 'run', 'other']); String.raw`docker run other`;"
    }),
    'integration-test-environment',
    true
  );

  expect(diagnostics).toHaveLength(0);
});
