import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles, lintRule } from '../test/utils.ts';

test('features construct errors in named factories in their root errors.ts', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule(
    { assert },
    'feature-errors',
    {
      'packages/server/src/themes/errors.ts': `
        import { ConflictException } from '@nestjs/common';
        export function themeConflict() { return new ConflictException('Already exists'); }
      `,
      'packages/server/src/themes/themes.repository.ts': `
        import { themeConflict } from './errors.ts';
        export function save() { throw themeConflict(); }
      `,
      'packages/server/src/themes/themes.service.ts': `
        import { ConflictException as Conflict } from '@nestjs/common';
        export function save() { throw new Conflict('Already exists'); }
      `,
      'packages/server/src/themes/support/parser.ts': `
        import * as api from '@study/server/api';
        export function fail() { throw new api.StudyError('invalid_input', 'Invalid file'); }
      `,
      'packages/server/src/settings/themes/support/parser.ts': `
        import { StudyError as Failure } from '../../../api/errors.ts';
        export function fail() { throw new Failure('invalid_input', 'Invalid file'); }
        export function own(Failure: new () => unknown) { return new Failure(); }
      `,
      'packages/server/src/settings/themes/support/local-parser.ts': `
        import { StudyError } from './errors.ts';
        export function fail() { throw new StudyError('invalid_input', 'Local failure'); }
      `,
      'packages/server/src/settings/themes/support/validation.shared.ts': `
        import { StudyError } from '../../../api/errors.ts';
        export function fail() { throw new StudyError('invalid_input', 'Invalid file'); }
        export function incomplete() { throw new TypeError('Missing field'); }
      `,
      'packages/server/src/themes/support/guard.ts': `
        export function fail() { throw new TypeError('Invalid data'); }
      `,
      'packages/server/src/themes/support/shadow.ts': `
        function Error() { return 1; }
        export function read() { return Error(); }
      `,
      'packages/server/src/notes/errors.ts': `
        import * as nest from '@nestjs/common';
        export class MissingNote extends nest.NotFoundException {}
        export default function bad() { return new Error('Bad'); }
      `,
      'packages/server/src/pages/errors.ts': `
        export const missingPage = () => new Error('Missing page');
      `,
      'packages/server/src/projects/errors.ts': `
        export async function missingProject() { return new Error('Missing project'); }
      `,
      'packages/server/src/generated-feature/errors.ts': 'export {};',
      'packages/server/src/themes/themes.service.spec.ts': `
        throw new Error('test fixture');
      `,
      'packages/server/src/core/database/db.ts': `
        throw new Error('database unavailable');
      `
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => `${filename.split('/packages/server/src/')[1]}: ${message}`)
      .sort()
  ).toEqual([
    'notes/errors.ts: Export error factories as named synchronous functions from errors.ts.',
    'notes/errors.ts: Export error factories as named synchronous functions from errors.ts.',
    'notes/errors.ts: Use a built-in exception or StudyError in a named error factory.',
    'pages/errors.ts: Export error factories as named synchronous functions from errors.ts.',
    'projects/errors.ts: Export error factories as named synchronous functions from errors.ts.',
    'settings/themes/support/parser.ts: Construct feature errors in settings/errors.ts and call a named factory.',
    'themes/support/guard.ts: Construct feature errors in themes/errors.ts and call a named factory.',
    'themes/support/parser.ts: Construct feature errors in themes/errors.ts and call a named factory.',
    'themes/themes.service.ts: Construct feature errors in themes/errors.ts and call a named factory.'
  ]);
});

test('repository lint enables the rule for existing and new features', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const source = `export function fail() { throw new Error('Failure'); }\n`;
  const diagnostics = await lintFiles(
    { assert },
    {
      'packages/server/src/themes/themes.service.ts': source,
      'packages/server/src/generated-feature/generated-feature.service.ts': source,
      'packages/server/src/core/database/db.ts': source
    },
    undefined,
    true
  );

  expect(
    diagnostics
      .filter(({ code }) => code === 'study(feature-errors)')
      .map(({ filename }) => filename.split('/packages/server/src/')[1])
      .sort()
  ).toEqual(['generated-feature/generated-feature.service.ts', 'themes/themes.service.ts']);
});
