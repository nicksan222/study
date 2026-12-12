import { test } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('environment variables are read only by main.ts and core configuration', async ({
  expect,
  assert
}) => {
  const source = `const { env } = process;
export const values = [process.env.STUDY_PORT, Bun.env['STUDY_HOME'], env];`;

  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'packages/server/src/main.ts': source,
      'packages/server/src/core/config/study-options.ts': source,
      'packages/server/src/notes/notes.service.ts': `export const port = process.env.STUDY_PORT;`,
      'packages/server/src/core/workflows/testing/open-core-app.ts': `export const home = Bun.env.STUDY_HOME;`,
      'packages/server/test/live.spec.ts': `const { env } = Bun;
export const home = env;`,
      'packages/client/src/lib/api/client.ts': `export const mode = process.env.NODE_ENV;`
    })
  ).toEqual([
    'packages/server/src/core/workflows/testing/open-core-app.ts',
    'packages/server/src/notes/notes.service.ts',
    'packages/server/test/live.spec.ts'
  ]);
});

test('only statically named env properties are reported', async ({ expect, assert }) => {
  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'packages/server/src/dynamic-member.ts':
        "const env = 'platform'; export const value = process[env];",
      'packages/server/src/dynamic-pattern.ts':
        "const env = 'version'; export const { [env]: value } = Bun;",
      'packages/server/src/literal-member.ts': "export const value = process['env'];",
      'packages/server/src/literal-pattern.ts': "export const { ['env']: value } = Bun;",
      'packages/server/src/template-member.ts': 'export const value = process[`env`];',
      'packages/server/src/template-pattern.ts': 'export const { [`env`]: value } = Bun;'
    })
  ).toEqual([
    'packages/server/src/literal-member.ts',
    'packages/server/src/literal-pattern.ts',
    'packages/server/src/template-member.ts',
    'packages/server/src/template-pattern.ts'
  ]);
});

test('environment reads resolve the runtime owner through imports and local bindings', async ({
  expect,
  assert
}) => {
  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'packages/server/src/aliased-owner.ts':
        'const runtime = Bun; export const { env } = runtime;',
      'packages/server/src/global-owner.ts': 'export const value = globalThis.Bun.env;',
      'packages/server/src/imported-default-owner.ts':
        "import runtime from 'node:process'; export const value = runtime.env;",
      'packages/server/src/imported-namespace-owner.ts':
        "import * as runtime from 'node:process'; export const { env } = runtime;",
      'packages/server/src/shadowed-owners.ts':
        'export function read(process: { env: string }, Bun: { env: string }) { const { env } = Bun; return [process.env, env]; }'
    })
  ).toEqual([
    'packages/server/src/aliased-owner.ts',
    'packages/server/src/global-owner.ts',
    'packages/server/src/imported-default-owner.ts',
    'packages/server/src/imported-namespace-owner.ts'
  ]);
});
