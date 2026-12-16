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

test('rejects direct reads of catalogued variables outside @study/env', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'environment', {
    'packages/env/src/index.ts': 'const token = Bun.env.STUDY_VOICE_MODELS_DIR;',
    'tooling/testing/remote/member.ts': 'const token = process.env.STUDY_VOICE_MODELS_DIR;',
    'tooling/testing/remote/computed.ts': `const token = Bun.env['STUDY_VOICE_MODELS_DIR'];`,
    'tooling/testing/remote/pattern.ts': 'const { STUDY_VOICE_MODELS_DIR } = process.env;',
    'tooling/testing/remote/write.ts':
      'process.env.STUDY_VOICE_MODELS_DIR = "x"; delete Bun.env.STUDY_VOICE_MODELS_DIR;',
    'tooling/testing/remote/other.ts':
      'const ci = Bun.env.CI; const name = "STUDY_VOICE_MODELS_DIR"; const value = Bun.env[name];'
  });

  assert.deepEqual(paths, [
    'tooling/testing/remote/computed.ts',
    'tooling/testing/remote/member.ts',
    'tooling/testing/remote/pattern.ts'
  ]);
});
