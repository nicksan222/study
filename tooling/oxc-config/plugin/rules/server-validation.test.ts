import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles, lintRule } from '../test/utils.ts';

test('server validation lives in pipe classes and the classes that own each rule', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule(
    { assert },
    'server-validation',
    {
      'packages/server/src/sources/pipes/link-input.pipe.ts': `
        import type { PipeTransform } from '@nestjs/common';
        export type LinkInput = { url: string };
        export class LinkInputPipe implements PipeTransform<LinkInput, LinkInput> {
          transform(input: LinkInput) { return input; }
        }
      `,
      'packages/server/src/sources/support/web-link.ts': `
        import * as featureErrors from '../errors.ts';
        export class WebLink {
          static parse(address: string) {
            if (!address) throw featureErrors.invalidInput('Empty link');
            return new WebLink();
          }
        }
        export function linkHost(address: string) { return new URL(address).host; }
        export function readLink(address: string) {
          if (!address) throw featureErrors.invalidInput('Empty link');
          return address;
        }
      `,
      'packages/server/src/sources/decoders/link.decoder.ts': `
        import * as featureErrors from '../errors.ts';
        export function validateLink(url: string): void {
          if (!url.startsWith('http')) throw featureErrors.invalidInput('Unsupported link');
        }
        const requireHost = (url: URL) => {
          if (!url.host) throw featureErrors.invalidInput('Missing host');
          return url.host;
        };
        export const checkLink = (url: string) => (url ? url : undefined);
        export function verifyLater(url: string) {
          return () => { throw featureErrors.invalidInput(url); };
        }
      `,
      'packages/server/src/notes/notes.repository.ts': `
        import * as featureErrors from './errors.ts';
        function required<T>(row: T | undefined): T {
          if (!row) throw featureErrors.notFound('Note not found');
          return row;
        }
        export class NotesRepository {
          require(row: unknown) { return required(row); }
        }
      `,
      'packages/server/src/core/database/table.ts': `
        export function assertColumns(columns: string[]) {
          for (const column of columns) if (!column) throw new Error('Unnamed column');
        }
      `,
      'packages/server/src/notes/notes.repository.spec.ts': `
        function requireFixture() { throw new Error('fixture'); }
      `,
      'packages/server/src/api/errors.ts': `
        export function assertKind(kind: string) { if (!kind) throw new Error('Unknown kind'); }
      `
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => {
        const [subject] = message.split(' ');
        const path = filename.split('/packages/server/src/')[1];

        return `${path}: ${subject}`;
      })
      .sort()
  ).toEqual([
    'core/database/table.ts: assertColumns',
    'notes/notes.repository.ts: required',
    'sources/decoders/link.decoder.ts: requireHost',
    'sources/decoders/link.decoder.ts: validateLink'
  ]);
});

test('repository lint enables the rule for server sources', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintFiles(
    { assert },
    {
      'packages/server/src/generated-feature/support/rules.ts': `
        import * as featureErrors from '../errors.ts';
        export function requireName(name: string) {
          if (!name) throw featureErrors.invalidInput('Name required');
        }
      `
    },
    undefined,
    true
  );

  expect(
    diagnostics
      .filter(({ code }) => code === 'study(server-validation)')
      .map(({ filename }) => filename.split('/packages/server/src/')[1])
  ).toEqual(['generated-feature/support/rules.ts']);
});
