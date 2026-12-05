import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('server specs resolve providers from the NestJS testing module', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'server-spec-harness',
    {
      'apps/server/src/notes/notes.service.spec.ts': `import { Test } from '@nestjs/testing';
import { NotesModule } from './notes.module.ts';
import { NotesService } from './notes.service.ts';
const module = await Test.createTestingModule({ imports: [NotesModule] }).compile();
export const notes = [module.get(NotesService), new Map(), new URL('.', import.meta.url), new AbortController()];`,
      'apps/server/src/pages/pages.service.spec.ts': `import { PagesService } from './pages.service.ts';
export const pages = new PagesService();`,
      'apps/server/src/pages/pages.service.ts': `import { PagesRepository } from './pages.repository.ts';
export const repository = new PagesRepository();`
    },
    true
  );

  expect(
    diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
  ).toEqual([
    'pages.service.spec.ts: Resolve providers from Test.createTestingModule instead of constructing them.'
  ]);
});
