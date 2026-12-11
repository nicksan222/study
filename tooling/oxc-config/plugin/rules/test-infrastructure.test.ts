import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRulePaths } from '../test/utils.ts';

test('native Vitest contexts and Testing Library helpers work directly in tests', async ({
  assert,
  expect
}) => {
  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/valid.test.ts': `import { test } from 'vite-plus/test';
      import { render } from '@testing-library/react';
      test('native context', (context) => context.expect(render).toBeDefined());
      test.each([1])('case data', (value) => { void value; });`,
    'apps/client/src/lib/invalid.ts': `import { render } from '@testing-library/react';
      export const mounted = render;`
  });

  expect(paths).toEqual(['apps/client/src/lib/invalid.ts']);
});

test('non-hoisted Vitest mocks require dynamic runtime subject imports', async ({
  assert,
  expect
}) => {
  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/static.test.ts': `import { vi } from 'vite-plus/test';
      import { useHost } from '#client/lib/host.ts';
      vi.doMock(import('#client/lib/host.ts'), () => ({ useHost: () => null }));
      void useHost;`,
    'apps/client/src/hoisted.test.ts': `import { vi } from 'vite-plus/test';
      import { useHost } from '#client/lib/host.ts';
      vi.mock(import('#client/lib/host.ts'), () => ({ useHost: () => null }));
      void useHost;`,
    'apps/client/src/dynamic.test.ts': `import { vi } from 'vite-plus/test';
      import type { Host } from '#client/lib/host.ts';
      const replace = vi.doMock;
      replace('#client/lib/host.ts', () => ({}));
      const host: Host = await import('#client/lib/host.ts');
      void host;`
  });

  expect(paths).toEqual(['apps/client/src/static.test.ts']);
});

test('application source cannot import test-only public facets', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/lib/bad.ts': "import { createAiMock } from '@study/server/testing/ai-mock';",
    'apps/server/src/settings/settings.service.ts':
      "import { createTestApp } from '@study/server/testing';",
    'apps/client/src/lib/api/control.ts': "export * from '@study/server/testing/control';",
    'apps/server/src/api/bad.ts': "export * from '@study/server/testing';",
    'apps/client/src/test/good.ts': "import { createAiMock } from '@study/server/testing/ai-mock';",
    'apps/client/src/render.test.ts':
      "import { renderInRouter } from '#client/test/render-in-router.tsx';",
    'apps/server/src/notes/good.test.ts': "import { createTestApp } from '@study/server/testing';",
    'apps/server/src/notes/notes.controller.spec.ts':
      "import { createTestApp } from '@study/server/testing';"
  });

  expect([...new Set(paths)].sort()).toEqual([
    'apps/client/src/lib/api/control.ts',
    'apps/client/src/lib/bad.ts',
    'apps/server/src/api/bad.ts',
    'apps/server/src/settings/settings.service.ts'
  ]);
});

test('integration runner tests remain subject to shared resource ownership rules', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'tooling/testing/integrations/runner.test.ts': `import { test } from 'vite-plus/test';
      test('process cleanup', async () => { Bun.spawn(['bun', 'server.ts']); });`
  });

  expect(paths).toEqual(['tooling/testing/integrations/runner.test.ts']);
});

test('standalone tests acquire database fixtures through the database test runner', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/server/test/database/bad.test.ts': `import { createTestDatabase } from './test-database.ts';
      import { test } from 'vite-plus/test';
      test('database', async () => { const fixture = await createTestDatabase(); });`,
    'apps/server/test/database/core-alias.test.ts': `import { Db } from '#core/database/index';
      import { test } from 'vite-plus/test';
      test('database', async () => { await Db.open(':memory:'); });`,
    'apps/client/src/bad.test.ts': `import { Db } from '../core/database/index.ts';
      import { test } from 'vite-plus/test';
      test('database', async () => { await Db.open(':memory:'); });`
  });

  expect([...new Set(paths)]).toEqual([
    'apps/client/src/bad.test.ts',
    'apps/server/test/database/bad.test.ts',
    'apps/server/test/database/core-alias.test.ts'
  ]);
});

test('ordinary tests can import native render and owned resources', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/ui.test.tsx': `import { render } from '@testing-library/react';`,
    'apps/client/src/protocol.test.ts': `import { testPolicy } from '@study/tooling/testing/unit';`,
    'apps/server/test/service.test.ts': `import { createTestApp } from '@study/server/testing';`,
    'apps/server/test/database/paths.test.ts': `import { temporaryDirectory } from '@study/server/testing/support';`,
    'apps/server/test/types.test.ts': `import type { TestApp } from '@study/server/testing';`,
    'apps/client/src/test/scenarios.tsx': `import { render } from '@testing-library/react';`,
    'apps/server/test/database/database.fixture.ts': `import { createTestDatabase } from './test-database.ts';`,
    'apps/client/src/features/material-library/test/support.tsx': `import { render } from '@testing-library/react';
      import { createAiMock } from '@study/server/testing/ai-mock';`,
    'apps/server/test/testing/page-transform.ts': `import { createTestResources } from '@study/server/testing/support';`,
    'apps/client/src/test/assistant.tsx': `import { render } from '@testing-library/react';`
  });

  expect(paths).toEqual([]);
});

test('fixture subject tests may import the primitives they are specifically testing', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/server/test/database/testing.test.ts': `import { test } from 'vite-plus/test';
      import { createTestDatabase } from './test-database.ts';
      test('fixture disposal', async () => { await using fixture = await createTestDatabase(); });`,
    'apps/server/test/testing/support/resources.test.ts': `import { temporaryDirectory } from '@study/server/testing/support';`,
    'apps/server/test/testing/support/process.test.ts': `import { spawnScopedProcess } from '@study/server/testing/support';`
  });

  expect(paths).toEqual([]);
});

test('canonical application callbacks are direct test registrations', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/valid.test.tsx': `import {test} from '#client/test/scenarios.tsx';
test('reader', async ({react}) => { await react.render(<div />); });`,
    'apps/server/src/notes/notes.service.spec.ts': `import { test } from 'vite-plus/test';
test('service', async () => { await run(); });`,
    'apps/client/src/hidden.test.ts': `import {test} from '#client/test/scenarios.tsx';
function wrap(fn) { return test('reader', fn); }`
  });

  expect(paths).toEqual(['apps/client/src/hidden.test.ts']);
});

test('sleep loops use the canonical observation helpers', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/test/e2e/harness/custom.ts': `export async function settle() {
      while (!ready) await new Promise((resolve) => setTimeout(resolve, 50)); }`,
    'apps/client/src/features/notes/poll.test.ts': `export async function work() {
      for (;;) { await new Promise((resolve) => setTimeout(resolve, 50)); } }`,
    'apps/client/test/alias.test.ts': `const pause = Bun.sleep;
      await pause(50);`,
    'apps/client/test/clock.test.ts': `const task = setTimeout(() => undefined, 1000);`,
    'apps/client/test/good.test.ts': `import { temporaryDirectory } from '@study/server/testing/support';
      await using directory = await temporaryDirectory();`,
    'apps/client/test/shadow.test.ts': `function check(setTimeout: any) {
      while (!ready) setTimeout('50 millis');
    }`
  });

  expect([...new Set(paths)]).toEqual([
    'apps/client/src/features/notes/poll.test.ts',
    'apps/client/test/alias.test.ts'
  ]);
});

test('tests use shared resource lifetimes and native polling instead of local machinery', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/server/test/process.test.ts': "Bun.spawn(['bun', 'server.ts']);",
    'apps/server/test/alias.test.ts':
      "import { spawn as launch } from 'bun'; launch(['bun', 'server.ts']);",
    'apps/server/test/constant.test.ts':
      "const runtime = Bun; const launch = runtime['spawnSync']; launch(['bun']);",
    'apps/server/test/namespace.test.ts': "import * as runtime from 'bun'; runtime.spawn(['bun']);",
    'apps/server/test/imported-constant.test.ts':
      "import { spawn } from 'bun'; const launch = spawn; launch(['bun']);",
    'apps/server/test/testing/custom.ts': "Bun.spawn(['bun']);",
    'apps/server/test/poll.test.ts': 'await Bun.sleep(50);',
    'apps/server/test/temp.test.ts': "import { $ } from 'bun'; await $`mktemp -d`;",
    'apps/server/test/good.test.ts': `import { test } from 'vite-plus/test';
test('uses shared helpers', async ({ spawnTestProcess, waitFor }) => {
  spawnTestProcess(['bun', 'server.ts']);
  await waitFor(() => true);
});`,
    'apps/server/test/shadow.test.ts': "function check(Bun: any) { Bun.spawn(['fixture']); }",
    'tooling/testing/runner.ts': "Bun.spawn(['bun', 'runner.ts']);"
  });

  expect([...new Set(paths)]).toEqual([
    'apps/server/test/alias.test.ts',
    'apps/server/test/constant.test.ts',
    'apps/server/test/imported-constant.test.ts',
    'apps/server/test/namespace.test.ts',
    'apps/server/test/poll.test.ts',
    'apps/server/test/process.test.ts',
    'apps/server/test/temp.test.ts'
  ]);
});

test('runner construction and configuration belong to the shared testing owners', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/client/src/custom.test.ts':
      "import { configure as setup } from '@testing-library/react'; setup({asyncUtilTimeout: 9000});",
    'apps/client/src/runner.ts':
      "import { createVitest } from 'vite-plus/test/node'; createVitest('test', {});",
    'apps/client/src/policy.test.ts':
      "import { vi as runner } from 'vite-plus/test'; runner.setConfig({retry: 3});",
    'apps/client/src/registration.test.ts': `import { test } from 'vite-plus/test';
 export function check(name: string, fn: any) { test(name, fn);
 }`,
    'apps/client/src/test/setup.ts': `import * as testing from '@testing-library/react';
 const setup = testing.configure;
 setup({asyncUtilTimeout: 1});
`,
    'apps/client/src/arrow.ts': `import { test } from 'vite-plus/test';
 export const check = (fn: any) => test('wrapped', fn);
`,
    'apps/client/src/function.ts': `import { test } from 'vite-plus/test';
 export const check = function(fn: any) { test('wrapped', fn);
 };
`,
    'apps/client/src/good.test.ts':
      "import { test } from 'vite-plus/test'; test('renders', () => {});",
    'tooling/testing/runner.ts':
      "import { createVitest } from 'vite-plus/test/node'; createVitest('test', {});"
  });

  expect([...new Set(paths)]).toEqual([
    'apps/client/src/arrow.ts',
    'apps/client/src/custom.test.ts',
    'apps/client/src/function.ts',
    'apps/client/src/policy.test.ts',
    'apps/client/src/registration.test.ts',
    'apps/client/src/runner.ts'
  ]);
});

test('application server specs own their processes under the plain runner', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
    'apps/server/src/core/clock/clock.service.spec.ts': "Bun.spawn(['bun', 'main.ts']);",
    'apps/server/src/notes/notes.controller.spec.ts': "Bun.spawn(['bun', 'main.ts']);",
    'apps/server/test/app.spec.ts': "Bun.spawn(['bun', 'main.ts']);",
    'apps/server/test/main.test.ts': "Bun.spawn(['bun', 'main.ts']);"
  });

  expect([...new Set(paths)]).toEqual(['apps/server/test/main.test.ts']);
});
