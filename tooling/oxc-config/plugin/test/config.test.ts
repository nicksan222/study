import { test } from '@study/testing';

import { header } from './file-description.ts';
import { lintFiles as lintSources, root } from './utils.ts';

// These fixtures exercise other policies; keep their module purposes documented.
const lintFiles: typeof lintSources = async (
  { assert: assertions }: Pick<test.unit.Context, 'assert'>,
  files,
  ...options
) => {
  const assert: test.Assert = assertions;

  return await lintSources(
    { assert },
    Object.fromEntries(
      Object.entries(files).map(([name, source]) => [name, header + '\n\n' + source])
    ),
    ...options
  );
};

test.unit.stable(
  'whole import type remains enforced by built-in rules without a boundary false positive',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      {
        'src/shared/inline-type.ts':
          "import { type Project } from '@study/contracts';\n\nexport type Entity = Project;\n"
      }
    );

    assert.ok(diagnostics.length > 0);
    assert.ok(diagnostics.every(({ code }) => !code.includes('package-boundary')));
    assert.ok(diagnostics.some(({ code }) => code.includes('consistent-type-specifier-style')));
  }
);

test.unit.stable(
  'Bun resolves package roots and explicit testing facets',
  ({ spawnTestProcessSync, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const result = spawnTestProcessSync(
      [
        process.execPath,
        '--eval',
        `
    for (const [specifier, suffix] of [
      ['@study/contracts', '/src/index.ts'],
      ['@study/testing', '/src/index.ts'],
      ['@study/testing/resources', '/src/resources.ts'],
      ['@study/testing/vitest', '/src/vitest.ts']
    ]) {
      if (!Bun.fileURLToPath(import.meta.resolve(specifier)).endsWith(suffix)) throw new Error(specifier);
      if (specifier !== '@study/testing/vitest') await import(specifier);
    }

    const testing = await import('@study/testing');

    if (typeof testing.test !== 'object' || typeof testing.createAiMock !== 'function')
      throw new Error('The public testing root must import without starting a runner');

    await import('@study/testing/resources');
  `
      ],
      { cwd: `${root}apps/server` }
    );

    assert.strictEqual(result.exitCode, 0, result.stderr.toString() || result.stdout.toString());
  }
);

test.unit.stable(
  'server tests reject Node mock imports and context mocking through built-in rules',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      {
        'src/notes/notes.controller.e2e-spec.ts': String.raw`import { test } from "vite-plus/test";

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
        'src/pages/pages.controller.e2e-spec.ts': String.raw`import { test } from "vite-plus/test";

test("real value", ({ onTestFinished, assert }) => {
  onTestFinished(() => {});
  assert.strictEqual(Math.max(1, 2), 2);
});`
      }
    );

    assert.strictEqual(diagnostics.length, 4, JSON.stringify(diagnostics));
    assert.strictEqual(
      diagnostics.filter(({ code }) => code.includes('no-restricted-properties')).length,
      2
    );
    assert.strictEqual(
      diagnostics.filter(({ code }) => code.includes('no-restricted-imports')).length,
      1
    );
    assert.strictEqual(
      diagnostics.filter(({ code }) => code === 'import(no-nodejs-modules)').length,
      1
    );
    assert.ok(
      diagnostics.every(({ filename }) => !filename.endsWith('/pages.controller.e2e-spec.ts'))
    );
  }
);

test.unit.stable(
  'server tests reject Vitest and Jest mocking imports',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      {
        'test/testing/vitest.ts': "export { vi as mocking } from 'vitest';\n",
        'test/testing/vite-plus.ts': "export { vi as mocking } from 'vite-plus/test';\n",
        'test/testing/jest.ts': "export { jest as mocking } from '@jest/globals';\n",
        'test/testing/jest-mock.ts': "export { fn } from 'jest-mock';\n"
      }
    );

    const restrictedImports = diagnostics.filter(({ code }) =>
      code.includes('no-restricted-imports')
    );

    assert.strictEqual(restrictedImports.length, 4, JSON.stringify(diagnostics));
    assert.ok(
      diagnostics.every(
        ({ code }) =>
          code.includes('no-restricted-imports') ||
          code.includes('prefer-vite-plus-imports') ||
          code === 'study(server-no-mocks)'
      )
    );
  }
);

test.unit.stable(
  'Nest specs and helpers use the native test harness imports',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintFiles(
      { assert },
      {
        'apps/server/src/notes/notes.controller.e2e-spec.ts':
          "export { NestFactory as bootstrap } from '@nestjs/core';",
        'apps/server/src/pages/pages.service.spec.ts': "export * as legacy from '@study/testing';",
        'apps/server/src/settings/settings.service.spec.ts':
          "import { test as legacy } from '@study/testing';\n\nexport const register = legacy;\n",
        'apps/server/src/voice/voice.service.spec.ts': "export { vi } from 'vite-plus/test';",
        'apps/server/test/testing/native.ts': "export { NestFactory } from '@nestjs/core';",
        'apps/server/src/main.ts': "export { NestFactory } from '@nestjs/core';",
        'apps/server/src/projects/projects.service.spec.ts':
          "export { DiscoveryService } from '@nestjs/core';\nexport { createAiMock } from '@study/testing';",
        'apps/server/test/database/db.test.ts': "export { test } from '@study/testing';",
        'apps/client/src/testing.spec.ts': "export { test } from '@study/testing';"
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
      'notes.controller.e2e-spec.ts',
      'pages.service.spec.ts',
      'settings.service.spec.ts',
      'voice.service.spec.ts'
    ]);
  }
);

test.unit.stable(
  'Vitest expectations accept a diagnostic message and reject a third argument',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const accepted = await lintFiles(
      { assert },
      {
        'apps/client/src/message.test.ts': String.raw`import { test } from "@study/testing";
test.unit.stable("message", ({ expect }) => {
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
        'apps/client/src/message.test.ts': String.raw`import { test } from "@study/testing";
test.unit.stable("message", ({ expect }) => {
  expect(1, "context", "extra").toBe(1);
});`
      },
      undefined,
      true
    );

    assert.strictEqual(rejected.length, 1, JSON.stringify(rejected));
    assert.strictEqual(rejected[0]?.code, 'study(test-infrastructure)');
  }
);
