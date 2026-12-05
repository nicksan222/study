import { test } from '@study/testing';

import { lintFiles, lintRule } from '../test/utils.ts';

test.unit.stable(
  'features construct errors in named factories in their root errors.ts',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule(
      { assert },
      'feature-errors',
      {
        'apps/server/src/themes/errors.ts': `
        import { ConflictException } from '@nestjs/common';
        export function themeConflict() { return new ConflictException('Already exists'); }
      `,
        'apps/server/src/themes/themes.repository.ts': `
        import { themeConflict } from './errors.ts';
        export function save() { throw themeConflict(); }
      `,
        'apps/server/src/themes/themes.service.ts': `
        import { ConflictException as Conflict } from '@nestjs/common';
        export function save() { throw new Conflict('Already exists'); }
      `,
        'apps/server/src/themes/support/parser.ts': `
        import * as contracts from '@study/contracts';
        export function fail() { throw new contracts.StudyError('invalid_input', 'Invalid file'); }
      `,
        'apps/server/src/themes/support/guard.ts': `
        export function fail() { throw new TypeError('Invalid data'); }
      `,
        'apps/server/src/themes/support/shadow.ts': `
        function Error() { return 1; }
        export function read() { return Error(); }
      `,
        'apps/server/src/notes/errors.ts': `
        import * as nest from '@nestjs/common';
        export class MissingNote extends nest.NotFoundException {}
        export default function bad() { return new Error('Bad'); }
      `,
        'apps/server/src/pages/errors.ts': `
        export const missingPage = () => new Error('Missing page');
      `,
        'apps/server/src/projects/errors.ts': `
        export async function missingProject() { return new Error('Missing project'); }
      `,
        'apps/server/src/generated-feature/errors.ts': 'export {};',
        'apps/server/src/themes/themes.service.spec.ts': `
        throw new Error('test fixture');
      `,
        'apps/server/src/core/database/db.ts': `
        throw new Error('database unavailable');
      `
      },
      true
    );

    expect(
      diagnostics
        .map(({ filename, message }) => `${filename.split('/apps/server/src/')[1]}: ${message}`)
        .sort()
    ).toEqual([
      'notes/errors.ts: Export error factories as named synchronous functions from errors.ts.',
      'notes/errors.ts: Export error factories as named synchronous functions from errors.ts.',
      'notes/errors.ts: Use a built-in exception or StudyError in a named error factory.',
      'pages/errors.ts: Export error factories as named synchronous functions from errors.ts.',
      'projects/errors.ts: Export error factories as named synchronous functions from errors.ts.',
      'themes/support/guard.ts: Construct feature errors in themes/errors.ts and call a named factory.',
      'themes/support/parser.ts: Construct feature errors in themes/errors.ts and call a named factory.',
      'themes/themes.service.ts: Construct feature errors in themes/errors.ts and call a named factory.'
    ]);
  }
);

test.unit.stable(
  'repository lint enables the rule for existing and new features',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const source = `export function fail() { throw new Error('Failure'); }\n`;
    const diagnostics = await lintFiles(
      { assert },
      {
        'apps/server/src/themes/themes.service.ts': source,
        'apps/server/src/generated-feature/generated-feature.service.ts': source,
        'apps/server/src/core/database/db.ts': source
      },
      undefined,
      true
    );

    expect(
      diagnostics
        .filter(({ code }) => code === 'study(feature-errors)')
        .map(({ filename }) => filename.split('/apps/server/src/')[1])
        .sort()
    ).toEqual(['generated-feature/generated-feature.service.ts', 'themes/themes.service.ts']);
  }
);
