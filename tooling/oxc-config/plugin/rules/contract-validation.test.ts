import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles, lintRule } from '../test/utils.ts';

test('entity and DTO refinements name static rules of the parallel validation class', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule(
    { assert },
    'contract-validation',
    {
      'packages/server/src/projects/entities/project.validation.ts': `
        const letters = /^\\p{L}+$/u;
        export type Monogram = string;
        export class ProjectValidation {
          private constructor() {}
          static monogram(value: string) { return letters.test(value) && ProjectValidation.short(value); }
          static atMost(limit: number) { return (items: unknown[]) => items.length <= limit; }
          private static short(value: string) { return value.length <= 3; }
        }
      `,
      'packages/server/src/projects/entities/project.entity.ts': `
        import { z } from 'zod';
        import { ProjectValidation } from './project.validation.ts';
        export const projectSchema = z.object({
          monogram: z.string().refine(ProjectValidation.monogram, 'monogram'),
          tags: z.array(z.string()).refine(ProjectValidation.atMost(8))
        });
      `,
      'packages/server/src/notes/entities/note.entity.ts': `
        import { z } from 'zod';
        import { ProjectValidation } from '../../projects/entities/project.validation.ts';
        function validTitle(value: string) { return value.length > 0; }
        export const noteSchema = z.object({
          title: z.string().refine(validTitle),
          body: z.string().refine((value) => value.trim() === value),
          tags: z.array(z.string()).superRefine(ProjectValidation.atMost(3))
        });
      `,
      'packages/server/src/notes/dto/rename-note.dto.ts': `
        import { z } from 'zod';
        export const renameNoteSchema = z.string().check((value) => value.length > 0);
      `,
      'packages/server/src/notes/entities/note.validation.ts': `
        export function title(value: string) { return value.length > 0; }
        export class NoteRules { static body(value: string) { return value.length > 0; } }
      `,
      'packages/server/src/notes/dto/rename-note.validation.ts': `
        export class RenameNoteValidation {
          readonly limit = 3;
          static title(value: string) { return this.short(value); }
          static short(value: string) { return value.length <= 3; }
        }
      `,
      'packages/server/src/notes/support/note-rules.ts': `
        import { z } from 'zod';
        export const anything = z.string().refine((value) => value.length > 0);
      `
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => {
        const path = filename.split('/packages/server/src/')[1];
        const kind = message.startsWith('Name this rule')
          ? 'inline rule'
          : message.startsWith('Refinements receive')
            ? 'unbound this'
            : 'validation shape';

        return `${path}: ${kind}`;
      })
      .sort()
  ).toEqual([
    'notes/dto/rename-note.dto.ts: inline rule',
    'notes/dto/rename-note.validation.ts: unbound this',
    'notes/dto/rename-note.validation.ts: validation shape',
    'notes/entities/note.entity.ts: inline rule',
    'notes/entities/note.entity.ts: inline rule',
    'notes/entities/note.entity.ts: inline rule',
    'notes/entities/note.validation.ts: validation shape',
    'notes/entities/note.validation.ts: validation shape',
    'notes/entities/note.validation.ts: validation shape'
  ]);
});

test('repository lint enables the rule for feature contracts', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintFiles(
    { assert },
    {
      'packages/server/src/generated-feature/entities/thing.entity.ts': `
        import { z } from 'zod';
        export const thingSchema = z.string().refine((value) => value.length > 0);
      `
    },
    undefined,
    true
  );

  expect(
    diagnostics
      .filter(({ code }) => code === 'study(contract-validation)')
      .map(({ filename }) => filename.split('/packages/server/src/')[1])
  ).toEqual(['generated-feature/entities/thing.entity.ts']);
});
