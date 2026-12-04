import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'every workspace rejects functional runtime and decorator validation packages',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'forbidden-packages',
      {
        'apps/client/src/lib/api/client.ts': `import { Effect } from 'effect';
import * as Platform from '@effect/platform-bun';
export const values = [Effect, Platform];`,
        'apps/server/src/notes/notes.service.ts': `import { IsString } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { z } from 'zod';
export const values = [IsString, plainToInstance, z];`,
        'packages/contracts/src/notes/notes.ts': `export const lazy = () => import('effect/Schema');
export * from 'effect-ish';`
      },
      true
    );

    expect(
      diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
    ).toEqual([
      'client.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
      'client.ts: Use NestJS providers, promises and Bun APIs; do not import this package.',
      'notes.service.ts: Validate with Zod schemas from @study/contracts; do not import this package.',
      'notes.service.ts: Validate with Zod schemas from @study/contracts; do not import this package.',
      'notes.ts: Use NestJS providers, promises and Bun APIs; do not import this package.'
    ]);
  }
);
