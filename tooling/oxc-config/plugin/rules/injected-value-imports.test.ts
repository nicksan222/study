import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('decorated constructors inject classes imported as values', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const injectable = 'const Injectable = () => (target: unknown) => target;\n';
  const paths = await lintRulePaths({ assert }, 'injected-value-imports', {
    'packages/server/src/notes/value.service.ts': `import { NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(private readonly notes: NotesRepository) {} }`,
    'packages/server/src/notes/type.service.ts': `import type { NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(private readonly notes: NotesRepository) {} }`,
    'packages/server/src/notes/inline.service.ts': `import { type NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(notes: NotesRepository) {} }`,
    'packages/server/src/notes/token.service.ts': `import type { Options } from './options.ts';
const Inject = (token: string) => () => token;
${injectable}@Injectable() export class NotesService { constructor(@Inject('options') private readonly options: Options) {} }`,
    'packages/server/src/notes/plain.ts': `import type { NotesRepository } from './notes.repository.ts';
export class Plain { constructor(readonly notes: NotesRepository) {} }`
  });

  expect(paths).toEqual([
    'packages/server/src/notes/inline.service.ts',
    'packages/server/src/notes/type.service.ts'
  ]);
});
