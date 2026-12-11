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
      'apps/server/src/main.ts': source,
      'apps/server/src/core/config/study-options.ts': source,
      'apps/server/src/notes/notes.service.ts': `export const port = process.env.STUDY_PORT;`,
      'apps/server/src/core/workflows/testing/open-core-app.ts': `export const home = Bun.env.STUDY_HOME;`,
      'apps/server/test/live.spec.ts': `const { env } = Bun;
export const home = env;`,
      'apps/client/src/lib/api/client.ts': `export const mode = process.env.NODE_ENV;`
    })
  ).toEqual([
    'apps/server/src/core/workflows/testing/open-core-app.ts',
    'apps/server/src/notes/notes.service.ts',
    'apps/server/test/live.spec.ts'
  ]);
});

test('only statically named env properties are reported', async ({ expect, assert }) => {
  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'apps/server/src/dynamic-member.ts':
        "const env = 'platform'; export const value = process[env];",
      'apps/server/src/dynamic-pattern.ts':
        "const env = 'version'; export const { [env]: value } = Bun;",
      'apps/server/src/literal-member.ts': "export const value = process['env'];",
      'apps/server/src/literal-pattern.ts': "export const { ['env']: value } = Bun;",
      'apps/server/src/template-member.ts': 'export const value = process[`env`];',
      'apps/server/src/template-pattern.ts': 'export const { [`env`]: value } = Bun;'
    })
  ).toEqual([
    'apps/server/src/literal-member.ts',
    'apps/server/src/literal-pattern.ts',
    'apps/server/src/template-member.ts',
    'apps/server/src/template-pattern.ts'
  ]);
});

test('environment reads resolve the runtime owner through imports and local bindings', async ({
  expect,
  assert
}) => {
  expect(
    await lintRulePaths({ assert }, 'server-configuration', {
      'apps/server/src/aliased-owner.ts': 'const runtime = Bun; export const { env } = runtime;',
      'apps/server/src/global-owner.ts': 'export const value = globalThis.Bun.env;',
      'apps/server/src/imported-default-owner.ts':
        "import runtime from 'node:process'; export const value = runtime.env;",
      'apps/server/src/imported-namespace-owner.ts':
        "import * as runtime from 'node:process'; export const { env } = runtime;",
      'apps/server/src/shadowed-owners.ts':
        'export function read(process: { env: string }, Bun: { env: string }) { const { env } = Bun; return [process.env, env]; }'
    })
  ).toEqual([
    'apps/server/src/aliased-owner.ts',
    'apps/server/src/global-owner.ts',
    'apps/server/src/imported-default-owner.ts',
    'apps/server/src/imported-namespace-owner.ts'
  ]);
});
