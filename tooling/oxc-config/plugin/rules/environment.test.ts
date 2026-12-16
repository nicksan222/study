import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

const catalog = 'packages/env/src/catalog.ts';

test('accepts the catalog shape and rejects every way to break it', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const valid = await lintRulePaths({ assert }, 'environment', {
    [catalog]: `export const variables = { A_TOKEN: 'Set it.', B: 'Set it too.' } as const;`
  });

  assert.deepEqual(valid, []);

  for (const source of [
    `export const variables = { A: 'x' };`,
    `export const testVariables = { A: 'x' } as const;`,
    `export const variables = { A: 'x' } as const; export const extra = 1;`,
    `export const variables = { B: 'x', A: 'y' } as const;`,
    `export const variables = { a: 'x' } as const;`,
    `export const variables = { A: '' } as const;`,
    `export const variables = { A: \`\${value}\` } as const;`,
    `export const variables = { ['A']: 'x' } as const;`
  ])
    assert.deepEqual(
      await lintRulePaths({ assert }, 'environment', { [catalog]: source }),
      [catalog],
      source
    );
});

test('rejects every environment access outside @study/env', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'environment', {
    'packages/env/src/index.ts': 'const token = Bun.env.STUDY_VOICE_MODELS_DIR;',
    'tooling/testing/remote/member.ts': 'const token = process.env.STUDY_VOICE_MODELS_DIR;',
    'tooling/testing/remote/computed.ts': `const name = 'CI'; const value = Bun.env[name];`,
    'tooling/testing/remote/pattern.ts': 'const { env } = process;',
    'tooling/testing/remote/spread.ts': 'const env = { ...Bun.env, EXTRA: "1" };',
    'tooling/testing/remote/write.ts': 'process.env.UNLISTED = "x";',
    'tooling/testing/remote/string.ts': 'const script = "console.log(Bun.env.CI)";',
    'tooling/testing/remote/type.ts': 'type Environment = typeof Bun.env;'
  });

  assert.deepEqual(paths, [
    'tooling/testing/remote/computed.ts',
    'tooling/testing/remote/member.ts',
    'tooling/testing/remote/pattern.ts',
    'tooling/testing/remote/spread.ts',
    'tooling/testing/remote/write.ts'
  ]);
});

test('only statically named env properties are reported', async ({ expect, assert }) => {
  expect(
    await lintRulePaths({ assert }, 'environment', {
      'tooling/dynamic-member.ts': "const env = 'platform'; export const value = process[env];",
      'tooling/dynamic-pattern.ts': "const env = 'version'; export const { [env]: value } = Bun;",
      'tooling/literal-member.ts': "export const value = process['env'];",
      'tooling/literal-pattern.ts': "export const { ['env']: value } = Bun;",
      'tooling/template-member.ts': 'export const value = process[`env`];',
      'tooling/template-pattern.ts': 'export const { [`env`]: value } = Bun;'
    })
  ).toEqual([
    'tooling/literal-member.ts',
    'tooling/literal-pattern.ts',
    'tooling/template-member.ts',
    'tooling/template-pattern.ts'
  ]);
});

test('environment access resolves the runtime owner through imports and local bindings', async ({
  expect,
  assert
}) => {
  expect(
    await lintRulePaths({ assert }, 'environment', {
      'tooling/aliased-owner.ts': 'const runtime = Bun; export const { env } = runtime;',
      'tooling/global-owner.ts': 'export const value = globalThis.Bun.env;',
      'tooling/imported-default-owner.ts':
        "import runtime from 'node:process'; export const value = runtime.env;",
      'tooling/imported-namespace-owner.ts':
        "import * as runtime from 'node:process'; export const { env } = runtime;",
      'tooling/shadowed-owners.ts':
        'export function read(process: { env: string }, Bun: { env: string }) { const { env } = Bun; return [process.env, env]; }'
    })
  ).toEqual([
    'tooling/aliased-owner.ts',
    'tooling/global-owner.ts',
    'tooling/imported-default-owner.ts',
    'tooling/imported-namespace-owner.ts'
  ]);
});
