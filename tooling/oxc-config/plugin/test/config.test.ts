import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintFiles, root } from './utils.ts';

function serverDiagnostics(diagnostics: Awaited<ReturnType<typeof lintFiles>>): string[] {
  return diagnostics
    .map(({ filename, code }) => `${filename.split('/packages/server/').at(-1)}: ${code}`)
    .sort();
}

test('type-only imports use top-level import type', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    {
      'src/notes/support/inline-type.ts':
        "import { type Project } from '@study/server/api';\n\nexport type Entity = Project;\n"
    }
  );

  assert.deepStrictEqual(serverDiagnostics(diagnostics), [
    'src/notes/support/inline-type.ts: import(consistent-type-specifier-style)',
    'src/notes/support/inline-type.ts: typescript(no-import-type-side-effects)'
  ]);
});

test('Bun resolves package roots and explicit testing facets', ({
  spawnTestProcessSync,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const result = spawnTestProcessSync(
    [
      process.execPath,
      '--eval',
      `
    for (const [specifier, suffix] of [
      ['@study/server/api', '/src/api/index.ts'],
      ['@study/server/testing/ai-mock', '/test/testing/ai-mock.ts'],
      ['@study/server/testing/support', '/test/testing/support/index.ts'],
      ['@study/tooling/testing/unit', '/tooling/testing/unit.ts']
    ]) {
      if (!Bun.fileURLToPath(import.meta.resolve(specifier)).endsWith(suffix)) throw new Error(specifier);
      if (specifier !== '@study/tooling/testing/unit') await import(specifier);
    }

    const support = await import('@study/server/testing/support');

    if (typeof support.temporaryDirectory !== 'function')
      throw new Error('Shared resource helpers must import independently of Vitest');
  `
    ],
    { cwd: `${root}packages/server` }
  );

  assert.strictEqual(result.exitCode, 0, result.stderr.toString() || result.stdout.toString());
});

test('server tests reject Node mock imports and context mocking through built-in rules', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    {
      'src/notes/notes.controller.spec.ts': String.raw`import { test } from "vite-plus/test";

test("mocked method", ({ mock, expect }) => {
  mock.method(Math, "random", () => 0.5);
  expect(Math.random()).toBe(0.5);
});`,
      'test/testing/mock-import.ts':
        "import { mock as tracker } from 'node:test';\n\nexport const mocking = tracker;\n",
      'test/testing/mock-destructure.ts': String.raw`export function tracker(context: { mock: unknown }) {
  const { mock: tracker } = context;

  return tracker;
}`,
      'src/pages/pages.controller.spec.ts': String.raw`import { test } from "vite-plus/test";

test("real value", ({ onTestFinished, assert }) => {
  onTestFinished(() => {});
  assert.strictEqual(Math.max(1, 2), 2);
});`
    }
  );

  assert.deepStrictEqual(serverDiagnostics(diagnostics), [
    'src/notes/notes.controller.spec.ts: eslint(no-restricted-properties)',
    'test/testing/mock-destructure.ts: eslint(no-restricted-properties)',
    'test/testing/mock-import.ts: eslint(no-restricted-imports)',
    'test/testing/mock-import.ts: import(no-nodejs-modules)'
  ]);
});

test('server tests reject Vitest and Jest mocking imports', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    {
      'test/testing/vitest.ts': "export { vi as mocking } from 'vitest';\n",
      'test/testing/vite-plus.ts': "export { vi as mocking } from 'vite-plus/test';\n",
      'test/testing/jest.ts': "export { jest as mocking } from '@jest/globals';\n",
      'test/testing/jest-mock.ts': "export { fn } from 'jest-mock';\n"
    }
  );

  assert.deepStrictEqual(serverDiagnostics(diagnostics), [
    'test/testing/jest-mock.ts: eslint(no-restricted-imports)',
    'test/testing/jest.ts: eslint(no-restricted-imports)',
    'test/testing/vite-plus.ts: eslint(no-restricted-imports)',
    'test/testing/vitest.ts: eslint(no-restricted-imports)',
    'test/testing/vitest.ts: vite-plus(prefer-vite-plus-imports)'
  ]);
});

test('Nest specs and helpers use the native test harness imports', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintFiles(
    { assert },
    {
      'packages/server/src/notes/notes.controller.spec.ts':
        "export { NestFactory as bootstrap } from '@nestjs/core';",
      'packages/server/src/settings/settings.service.spec.ts':
        "export { test as tooling } from '@study/tooling/testing/unit';",
      'packages/server/src/voice/voice.service.spec.ts': "export { vi } from 'vite-plus/test';",
      'packages/server/test/testing/native.ts': "export { NestFactory } from '@nestjs/core';",
      'packages/server/src/main.ts': "export { NestFactory } from '@nestjs/core';",
      'packages/server/src/projects/projects.service.spec.ts':
        "export { DiscoveryService } from '@nestjs/core';\nexport { testPolicy } from '@study/server/testing/support';",
      'packages/server/test/database/db.test.ts': "export { test } from 'vite-plus/test';",
      'packages/client/src/testing.spec.ts': "export { test } from 'vite-plus/test';"
    },
    undefined,
    true
  );

  assert.ok(
    diagnostics.every(({ code }) => code === 'eslint(no-restricted-imports)'),
    JSON.stringify(diagnostics)
  );
  assert.deepStrictEqual(diagnostics.map(({ filename }) => filename.split('/').at(-1)).sort(), [
    'native.ts',
    'notes.controller.spec.ts',
    'settings.service.spec.ts',
    'voice.service.spec.ts'
  ]);
});

test('Vitest expectations accept a diagnostic message and reject a third argument', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const accepted = await lintFiles(
    { assert },
    {
      'packages/client/src/message.test.ts': String.raw`import { test, expect } from "vite-plus/test";

test("message", () => {
  expect(1, "context").toBe(1);
});`
    },
    undefined,
    true
  );

  assert.strictEqual(accepted.length, 0, JSON.stringify(accepted));
  const rejected = await lintFiles(
    { assert },
    {
      'packages/client/src/message.test.ts': String.raw`import { test, expect } from "vite-plus/test";

test("message", () => {
  expect(1, "context", "extra").toBe(1);
});`
    },
    undefined,
    true
  );

  assert.strictEqual(rejected.length, 1, JSON.stringify(rejected));
  assert.strictEqual(rejected[0]?.code, 'vitest(valid-expect)');
});
