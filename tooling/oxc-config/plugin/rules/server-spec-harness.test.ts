import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'server specs resolve providers from the NestJS testing module',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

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
        'apps/server/src/notes/notes.controller.e2e-spec.ts':
          "import { test } from '@study/testing';",
        'apps/server/test/app.e2e-spec.ts': `import { NestFactory } from '@nestjs/core';
export const app = NestFactory;`,
        'apps/server/test/testing/create-test-app.ts': `import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../src/app.module.ts';
export const app = [NestFactory, new AppModule()];`,
        'apps/server/src/main.ts': `import { NestFactory } from '@nestjs/core';
export const app = NestFactory;`
      },
      true
    );

    expect(
      diagnostics.map(({ filename, message }) => `${filename.split('/').at(-1)}: ${message}`).sort()
    ).toEqual([
      'app.e2e-spec.ts: Server tests create applications with Test.createTestingModule.',
      'create-test-app.ts: Server tests create applications with Test.createTestingModule.',
      'notes.controller.e2e-spec.ts: Register NestJS specs directly with vite-plus/test.',
      'pages.service.spec.ts: Resolve providers from Test.createTestingModule instead of constructing them.'
    ]);
  }
);
