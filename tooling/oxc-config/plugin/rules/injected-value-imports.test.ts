import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

test.unit.stable(
  'decorated constructors inject classes imported as values',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const injectable = 'const Injectable = () => (target: unknown) => target;\n';
    const paths = await lintRulePaths({ assert }, 'injected-value-imports', {
      'apps/server/src/notes/value.service.ts': `import { NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(private readonly notes: NotesRepository) {} }`,
      'apps/server/src/notes/type.service.ts': `import type { NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(private readonly notes: NotesRepository) {} }`,
      'apps/server/src/notes/inline.service.ts': `import { type NotesRepository } from './notes.repository.ts';
${injectable}@Injectable() export class NotesService { constructor(notes: NotesRepository) {} }`,
      'apps/server/src/notes/token.service.ts': `import type { Options } from './options.ts';
const Inject = (token: string) => () => token;
${injectable}@Injectable() export class NotesService { constructor(@Inject('options') private readonly options: Options) {} }`,
      'apps/server/src/notes/plain.ts': `import type { NotesRepository } from './notes.repository.ts';
export class Plain { constructor(readonly notes: NotesRepository) {} }`
    });

    expect(paths).toEqual([
      'apps/server/src/notes/inline.service.ts',
      'apps/server/src/notes/type.service.ts'
    ]);
  }
);
