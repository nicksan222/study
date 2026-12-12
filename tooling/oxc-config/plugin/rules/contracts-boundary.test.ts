import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('public server API imports only the browser-safe contract graph', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'contracts-boundary', {
    'packages/server/src/api/index.ts': "export * from '../notes/notes.contract.ts';",
    'packages/server/src/api/ids.ts': "import { z } from 'zod'; export const id = z.string();",
    'packages/server/src/api/protocol.ts': "export { oc } from '@orpc/contract';",
    'packages/server/src/api/client.ts': "export { RPCLink } from '@orpc/client/fetch';",
    'packages/server/src/notes/notes.contract.ts': `import { id } from '../api/ids.ts';
import { noteSchema } from './entities/note.entity.ts';
export const notes = [id, noteSchema];`,
    'packages/server/src/notes/entities/note.entity.ts':
      "export { sniff } from '../../sources/support/sniff.shared.ts';",
    'packages/server/src/notes/assistant/dto/tool-input.dto.spec.ts':
      "import { test } from 'vite-plus/test'; import fc from 'fast-check'; export const checks = [test, fc];",
    'packages/server/src/settings/themes/themes.contract.ts':
      "export { theme } from './entities/theme.entity.ts';",
    'packages/server/src/settings/themes/entities/theme.entity.ts':
      "export { theme } from '@study/theme';",
    'packages/server/src/sources/support/sniff.shared.ts': "export const sniff = () => 'text';",
    'packages/server/src/sources/support/private.ts': "export { file } from 'bun';",
    'packages/server/src/sources/support/unsafe.shared.ts': "export * from './private.ts';",
    'packages/server/src/projects/entities/bun.entity.ts': "export { file } from 'bun';",
    'packages/server/src/projects/entities/database.entity.ts': "export { eq } from 'drizzle-orm';",
    'packages/server/src/projects/entities/dynamic.entity.ts':
      'export const load = (name: string) => import(name);',
    'packages/server/src/projects/entities/framework.entity.ts':
      "export { Injectable } from '@nestjs/common';",
    'packages/server/src/projects/entities/native.entity.ts':
      "export { readFile } from 'node:fs/promises';",
    'packages/server/src/projects/entities/private.entity.ts':
      "export type { NotesService } from '../../notes/notes.service.ts';",
    'packages/server/src/projects/entities/test.entity.ts': "export * from 'vite-plus/test';",
    'packages/server/src/projects/entities/workspace.entity.ts':
      "export { names } from '../../../../../packages/localization/src/index.ts';",
    'packages/server/src/api/private.ts': "export * from '@study/server/testing';",
    'packages/server/src/api/core.ts': "export * from '../core/core.module.ts';"
  });

  expect(paths).toEqual([
    'packages/server/src/api/core.ts',
    'packages/server/src/api/private.ts',
    'packages/server/src/projects/entities/bun.entity.ts',
    'packages/server/src/projects/entities/database.entity.ts',
    'packages/server/src/projects/entities/dynamic.entity.ts',
    'packages/server/src/projects/entities/framework.entity.ts',
    'packages/server/src/projects/entities/native.entity.ts',
    'packages/server/src/projects/entities/private.entity.ts',
    'packages/server/src/projects/entities/test.entity.ts',
    'packages/server/src/projects/entities/workspace.entity.ts',
    'packages/server/src/sources/support/unsafe.shared.ts'
  ]);
});
