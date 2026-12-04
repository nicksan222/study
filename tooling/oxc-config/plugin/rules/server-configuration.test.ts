import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

test.unit.stable(
  'environment variables are read only by main.ts and core configuration',
  async ({ expect, assert }) => {
    const source = `const { env } = process;
export const values = [process.env.STUDY_PORT, Bun.env['STUDY_HOME'], env];`;

    expect(
      await lintRulePaths({ assert }, 'server-configuration', {
        'apps/server/src/main.ts': source,
        'apps/server/src/core/config/study-options.ts': source,
        'apps/server/src/notes/notes.service.ts': `export const port = process.env.STUDY_PORT;`,
        'apps/server/src/core/workflows/testing/open-core-app.ts': `export const home = Bun.env.STUDY_HOME;`,
        'apps/server/test/live.e2e-spec.ts': `const { env } = Bun;
export const home = env;`,
        'apps/client/src/lib/api/client.ts': `export const mode = process.env.NODE_ENV;`
      })
    ).toEqual([
      'apps/server/src/core/workflows/testing/open-core-app.ts',
      'apps/server/src/notes/notes.service.ts',
      'apps/server/test/live.e2e-spec.ts'
    ]);
  }
);
