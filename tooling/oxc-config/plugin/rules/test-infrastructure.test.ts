import { test } from '@study/testing';

import { lintRulePaths } from '../test/utils.ts';

test.unit.stable(
  'test fixture parameters are explicitly destructured while case data stays positional',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/opaque.test.ts': `import { test } from '@study/testing';
      test.unit.stable('opaque', (context) => context.expect(true).toBe(true));`,
      'apps/client/src/opaque-after-hook.test.ts': `import { test } from '@study/testing';
      test.unit.afterEach((context) => context.expect(true).toBe(true));`,
      'apps/client/src/opaque-hook.test.ts': `import { test } from '@study/testing';
      test.unit.beforeEach((context) => context.expect(true).toBe(true));`,
      'apps/client/src/valid.test.ts': `import { test } from '@study/testing';
      test.unit.stable('no fixtures', () => {});
      test.unit.stable.each([1])('case data', (value) => { void value; });
      test.unit.stable.for([1])('case and fixtures', (value, { expect }) => { expect(value).toBe(1); });`
    });

    expect(paths).toEqual([
      'apps/client/src/opaque-after-hook.test.ts',
      'apps/client/src/opaque-hook.test.ts',
      'apps/client/src/opaque.test.ts'
    ]);
  }
);

test.unit.stable(
  'module mocks come from lazy callback fixtures instead of the test namespace',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/static.test.ts': `import { test } from '@study/testing';
      test.mock('#client/lib/host.ts', () => ({}));`,
      'apps/client/src/computed.test.ts': `import { test } from '@study/testing';
      test['mock']('#client/lib/host.ts', () => ({}));`,
      'apps/client/src/hoisted.test.ts': `import { test } from '@study/testing';
      const state = test.hoisted(() => ({}));`,
      'apps/client/src/native.test.ts': `import { test } from '@study/testing';
      test.unit.stable('module', () => test.vi.doMock('#client/lib/host.ts', () => ({})));`,
      'apps/client/src/alias.test.ts': `import { test } from '@study/testing';
      const moduleMock = test.vi.mock;
      moduleMock('#client/lib/host.ts', () => ({}));`,
      'apps/client/src/scoped.test.ts': `import { test } from '@study/testing';
      test.unit.stable('module', async ({ mock, expect }) => {
        mock('#client/lib/host.ts', () => ({}));
        const host = await import('#client/lib/host.ts');
        expect(host).toBeDefined();
      });`
    });

    expect([...new Set(paths)].sort()).toEqual([
      'apps/client/src/alias.test.ts',
      'apps/client/src/computed.test.ts',
      'apps/client/src/hoisted.test.ts',
      'apps/client/src/native.test.ts',
      'apps/client/src/static.test.ts'
    ]);
  }
);

test.unit.stable(
  'callback module mocks require a dynamic subject import but ignore type-only imports and mock functions',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/static-subject.test.ts': `import { test } from '@study/testing';
      import { useHost } from '#client/lib/host.ts';
      test.unit.stable('mocked subject', async ({ mock }) => {
        mock('#client/lib/host.ts', () => ({ useHost: () => null }));
        await import('#client/lib/host.ts');
        void useHost;
      });`,
      'apps/client/src/aliased-static-subject.test.ts': `import { test } from '@study/testing';
      import { useHost } from '#client/lib/host.ts';
      test.unit.stable('aliased mock fixture', async ({ mock: register }) => {
        register('#client/lib/host.ts', () => ({ useHost: () => null }));
        void useHost;
      });`,
      'apps/client/src/side-effect-static-subject.test.ts': `import { test } from '@study/testing';
      import '#client/lib/host.ts';
      test.unit.beforeEach(({ mock }) => mock('#client/lib/host.ts', () => ({})));`,
      'apps/client/src/for-static-subject.test.ts': `import { test } from '@study/testing';
      import { useHost } from '#client/lib/host.ts';
      test.unit.stable.for([1])('mock fixture after case args', async (_value, { mock }) => {
        const register = mock;
        register('#client/lib/host.ts', () => ({ useHost: () => null }));
        void useHost;
      });`,
      'apps/client/src/type-only-subject.test.ts': `import { test } from '@study/testing';
      import type { Host } from '#client/lib/host.ts';
      test.unit.stable('typed subject', async ({ mock }) => {
        const register = mock;
        register('#client/lib/host.ts', () => ({}));
        let host: Host | undefined;
        void host;
      });`,
      'apps/client/src/ordinary-mock-function.test.ts': `import { test } from '@study/testing';
      test.unit.stable('ordinary mock function', async () => {
        const mock = (source: string) => source;
        mock('#client/lib/host.ts');
      });`
    });

    expect(paths).toEqual([
      'apps/client/src/aliased-static-subject.test.ts',
      'apps/client/src/for-static-subject.test.ts',
      'apps/client/src/side-effect-static-subject.test.ts',
      'apps/client/src/static-subject.test.ts'
    ]);
  }
);

test.unit.stable(
  'test-body helpers must come from callback parameters in tests and test helpers',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/namespace-helper.test.ts': `import { test } from '@study/testing';
      test.unit.stable('helper', () => test.expect(true).toBe(true));`,
      'apps/client/src/namespace-alias.test.ts': `import { test } from '@study/testing';
      test.unit.stable('helper', () => {
        const { assert: assertion } = test;
        assertion.ok(true);
      });`,
      'apps/client/src/three-argument-expect.test.ts': `import { test } from '@study/testing';
      test.unit.stable('diagnostic arity', ({ expect: assertion }) => {
        assertion(true, 'diagnostic', 'unsupported extra argument');
      });`,
      'apps/client/src/fixture-rest.test.ts': `import { test } from '@study/testing';
      test.unit.stable('opaque fixture rest', ({ expect, ...helpers }) => {
        helpers.expect(true).toBe(true);
      });`,
      'apps/client/src/fixture-spread.test.ts': `import { test } from '@study/testing';
      test.unit.stable('opaque fixture spread', (context) => {
        const helpers = { ...context };
        void helpers;
      });`,
      'apps/client/src/namespace-spread.test.ts': `import { test } from '@study/testing';
      const helpers = { ...test };`,
      'apps/client/src/case-rest.test.ts': `import { test } from '@study/testing';
      test.unit.stable.for([{ value: 1, extra: 2 }])('case rest', ({ value, ...rest }, { expect }) => {
        expect(value + rest.extra).toBe(3);
      });`,
      'apps/client/src/test/helper-utils.ts': `import { test } from '@study/testing';
      export const waitForReady = () => test.waitFor(() => true);`,
      'apps/client/src/testing/helper-utils.ts': `import { test } from '@study/testing';
      export const assertReady = () => test.assert.ok(true);`,
      'apps/client/src/lib/test-helper.ts': `import { test } from '@study/testing';
      export const waitForReady = () => test.waitFor(() => true);`,
      'apps/client/src/fixture-helper.test.ts': `import { test } from '@study/testing';
      test.unit.stable('fixture helper', ({ expect, screen }) => {
        expect(screen.queryByRole('button')).toBeNull();
      });`,
      'apps/client/src/allowed-test-namespace.test.ts': `import { test } from '@study/testing';
      test.unit.describe('group', () => {});
      test.unit.beforeEach(() => {});
      test.unit.stable('classified', () => {});`
    });

    expect(paths).toEqual([
      'apps/client/src/fixture-rest.test.ts',
      'apps/client/src/fixture-spread.test.ts',
      'apps/client/src/lib/test-helper.ts',
      'apps/client/src/namespace-alias.test.ts',
      'apps/client/src/namespace-helper.test.ts',
      'apps/client/src/namespace-spread.test.ts',
      'apps/client/src/test/helper-utils.ts',
      'apps/client/src/testing/helper-utils.ts',
      'apps/client/src/three-argument-expect.test.ts'
    ]);
  }
);

test.unit.stable(
  'application source cannot import test-only public facets',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/lib/bad.ts':
        "import { rpcValuesTransport } from '@study/contracts/react/testing';",
      'apps/server/src/settings/settings.service.ts':
        "import { createServerFixture } from '@study/server/testing';",
      'apps/client/src/lib/api/control.ts': "export * from '@study/server/testing/control';",
      'packages/contracts/src/bad.ts': "export * from '@study/contracts/testing';",
      'apps/client/src/test/good.ts':
        "import { rpcValuesTransport } from '@study/contracts/react/testing';",
      'apps/client/src/render.test.ts':
        "import { renderInRouter } from '#client/test/render-in-router.tsx';",
      'apps/server/src/notes/good.test.ts':
        "import { createServerFixture } from '@study/server/testing';"
    });

    expect([...new Set(paths)].sort()).toEqual([
      'apps/client/src/lib/api/control.ts',
      'apps/client/src/lib/bad.ts',
      'apps/client/src/render.test.ts',
      'apps/server/src/notes/good.test.ts',
      'apps/server/src/settings/settings.service.ts',
      'packages/contracts/src/bad.ts'
    ]);
  }
);

test.unit.stable(
  'integration runner tests remain subject to shared resource ownership rules',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'tooling/testing/integrations/runner.test.ts': `import { test } from '@study/testing';
      test.unit.stable('process cleanup', async () => { Bun.spawn(['bun', 'server.ts']); });`
    });

    expect(paths).toEqual(['tooling/testing/integrations/runner.test.ts']);
  }
);

test.unit.stable(
  'application tests cannot construct database or server fixtures directly',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/server/test/database/bad.test.ts': `import { createTestDatabase } from './test-database.ts';
      import { test } from '@study/testing';
      test.unit.stable('database', async () => { const fixture = await createTestDatabase(); });`,
      'apps/server/test/bad.test.ts': `import { createServerFixture } from '@study/server/testing';
      import { test } from '@study/testing';
      test.unit.stable('RPC', async () => { await using fixture = await createServerFixture(); });`,
      'apps/server/test/testing/owned.ts': `import { createServerFixture } from '@study/server/testing';
      export const fixture = () => createServerFixture();`,
      'apps/client/src/bad.test.ts': `import { Db } from '../core/database/index.ts';
      import { test } from '@study/testing';
      test.unit.stable('database', async () => { await Db.open(':memory:'); });`,
      'apps/server/test/server-open.test.ts': `import { App } from '@study/server/testing';
      import { test } from '@study/testing';
      test.unit.stable('server', async () => { await App.open(); });`,
      'apps/server/test/server-test.test.ts': `import { createServerTest } from '#testing/server-test';
      import { test } from '@study/testing';
      test.unit.stable('server', async () => { await createServerTest(); });`
    });

    expect([...new Set(paths)]).toEqual([
      'apps/client/src/bad.test.ts',
      'apps/server/test/bad.test.ts',
      'apps/server/test/database/bad.test.ts',
      'apps/server/test/server-open.test.ts',
      'apps/server/test/server-test.test.ts'
    ]);
  }
);

test.unit.stable(
  'ordinary tests use the public facade instead of low-level testing facets',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/ui.test.tsx': `import { render } from '@testing-library/react';`,
      'apps/client/src/protocol.test.ts': `import { rpcValuesTransport } from '@study/contracts/react/testing';`,
      'apps/server/test/service.test.ts': `import { createServerFixture } from '@study/server/testing';`,
      'apps/server/test/database/paths.test.ts': `import { temporaryDirectory } from '@study/testing/resources';`,
      'apps/server/test/types.test.ts': `import type { ServerTestContext } from '@study/server/testing';`,
      'apps/client/src/test/scenarios.tsx': `import { render } from '@testing-library/react';`,
      'apps/server/test/testing/scenarios.ts': `import { createTestDatabase } from '../database/test-database.ts';`,
      'apps/client/src/features/material-library/test/support.tsx': `import { render } from '@testing-library/react';
      import { rpcHandlersTransport } from '@study/contracts/react/testing';`,
      'apps/server/test/testing/page-transform.ts': `import { createTestResources } from '@study/testing/resources';`,
      'apps/client/src/test/assistant.tsx': `import { render } from '@testing-library/react';`
    });

    expect([...new Set(paths)].sort()).toEqual([
      'apps/client/src/protocol.test.ts',
      'apps/client/src/ui.test.tsx',
      'apps/server/test/database/paths.test.ts',
      'apps/server/test/service.test.ts'
    ]);
  }
);

test.unit.stable(
  'fixture subject tests may import the primitives they are specifically testing',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/server/test/database/testing.test.ts': `import { test } from '@study/testing';
      import { createTestDatabase } from './test-database.ts';
      test.unit.stable('fixture disposal', async () => { await using fixture = await test.createTestDatabase(); });`,
      'packages/testing/test/resources.test.ts': `import { temporaryDirectory } from '@study/testing/resources';`,
      'packages/testing/test/process.test.ts': `import { spawnScopedProcess } from '@study/testing/process';`,
      'packages/testing/test/ordinary.test.ts': `import { temporaryDirectory } from '@study/testing/resources';`
    });

    expect(paths).toEqual(['packages/testing/test/ordinary.test.ts']);
  }
);

test.unit.stable(
  'public namespace cannot expose fixture constructors to ordinary tests',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/server/test/direct.test.ts': `import { test } from '@study/testing';
      test.unit.stable('database', async () => { await test.createTestDatabase(); });
      test.unit.stable('server', async () => { await test.createServerFixture(); });`,
      'apps/server/test/testing/scenarios.ts': `import { test } from '@study/testing';
      test.createServerFixture();`
    });

    expect([...new Set(paths)]).toEqual(['apps/server/test/direct.test.ts']);
  }
);

test.unit.stable(
  'canonical application callbacks are direct test registrations',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/valid.test.ts': `import {test} from '#client/test/scenarios.tsx';
test.unit.stable('reader', async ({react}) => { await react.render(<div />); });`,
      'apps/server/test/valid.test.ts': `import {test} from '#testing/scenarios';
test.unit.stable('service', async ({server}) => { await server.run(); });`,
      'apps/client/src/hidden.test.ts': `import {test} from '#client/test/scenarios.tsx';
function wrap(fn) { return test.unit.stable('reader', fn); }`
    });

    expect(paths).toEqual(['apps/client/src/valid.test.ts']);
  }
);

test.unit.stable(
  'sleep loops use the canonical observation helpers',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/test/e2e/harness/custom.ts': `export async function settle() {
      while (!ready) await new Promise((resolve) => setTimeout(resolve, 50)); }`,
      'apps/client/src/features/notes/poll.test.ts': `export async function work() {
      for (;;) { await new Promise((resolve) => setTimeout(resolve, 50)); } }`,
      'apps/client/test/alias.test.ts': `const pause = Bun.sleep;
      await pause(50);`,
      'apps/client/test/clock.test.ts': `const task = setTimeout(() => undefined, 1000);`,
      'apps/client/test/good.test.ts': `import { temporaryDirectory } from '@study/testing/resources';
      await using directory = await temporaryDirectory();`,
      'apps/client/test/shadow.test.ts': `function check(setTimeout: any) {
      while (!ready) setTimeout('50 millis');
    }`
    });

    expect([...new Set(paths)]).toEqual([
      'apps/client/src/features/notes/poll.test.ts',
      'apps/client/test/alias.test.ts',
      'apps/client/test/good.test.ts'
    ]);
  }
);

test.unit.stable(
  'tests use shared resource lifetimes and native polling instead of local machinery',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/server/test/process.test.ts': "Bun.spawn(['bun', 'server.ts']);",
      'apps/server/test/alias.test.ts':
        "import { spawn as launch } from 'bun'; launch(['bun', 'server.ts']);",
      'apps/server/test/constant.test.ts':
        "const runtime = Bun; const launch = runtime['spawnSync']; launch(['bun']);",
      'apps/server/test/namespace.test.ts':
        "import * as runtime from 'bun'; runtime.spawn(['bun']);",
      'apps/server/test/imported-constant.test.ts':
        "import { spawn } from 'bun'; const launch = spawn; launch(['bun']);",
      'apps/server/test/testing/custom.ts': "Bun.spawn(['bun']);",
      'apps/server/test/poll.test.ts': 'await Bun.sleep(50);',
      'apps/server/test/temp.test.ts': "import { $ } from 'bun'; await $`mktemp -d`;",
      'apps/server/test/good.test.ts': `import { test } from '@study/testing';
test.unit.stable('uses shared helpers', async ({ spawnTestProcess, waitFor }) => {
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
  }
);

test.unit.stable(
  'runner construction and configuration belong to the shared testing owners',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/custom.test.ts':
        "import { configure as setup } from '@testing-library/react'; setup({asyncUtilTimeout: 9000});",
      'apps/client/src/runner.ts':
        "import { createVitest } from 'vite-plus/test/node'; createVitest('test', {});",
      'apps/client/src/policy.test.ts':
        "import { vi as runner } from 'vite-plus/test'; runner.setConfig({retry: 3});",
      'apps/client/src/registration.test.ts': `import { test } from '@study/testing';
 export function check(name: string, fn: any) { test.unit.stable(name, fn);
 }`,
      'apps/client/src/test/setup.ts': `import * as testing from '@testing-library/react';
 const setup = testing.configure;
 setup({asyncUtilTimeout: 1});
`,
      'apps/client/src/arrow.ts': `import { test } from '@study/testing';
 export const check = (fn: any) => test.unit.stable('wrapped', fn);
`,
      'apps/client/src/function.ts': `import { test } from '@study/testing';
 export const check = function(fn: any) { test.unit.stable('wrapped', fn);
 };
`,
      'apps/client/src/good.test.ts':
        "import { test } from '@study/testing'; test.unit.stable('renders', () => {});",
      'packages/testing/src/react/setup.ts':
        "import { configure } from '@testing-library/react'; configure({asyncUtilTimeout: 5000});",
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
  }
);

test.unit.stable(
  'application server specs own their processes under the plain runner',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/server/src/core/clock/clock.service.spec.ts': "Bun.spawn(['bun', 'main.ts']);",
      'apps/server/src/notes/notes.controller.e2e-spec.ts': "Bun.spawn(['bun', 'main.ts']);",
      'apps/server/test/app.e2e-spec.ts': "Bun.spawn(['bun', 'main.ts']);",
      'apps/server/test/main.test.ts': "Bun.spawn(['bun', 'main.ts']);"
    });

    expect([...new Set(paths)]).toEqual(['apps/server/test/main.test.ts']);
  }
);

test.unit.stable(
  'client api specs render through the shared React harness but not raw testing libraries',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const paths = await lintRulePaths({ assert }, 'test-infrastructure', {
      'apps/client/src/lib/api/harness.spec.tsx':
        "import { createReactHarness } from '@study/testing/react'; createReactHarness();",
      'apps/client/src/lib/api/raw.spec.tsx': "import { render } from '@testing-library/react';",
      'apps/client/src/pages/notes/harness.test.tsx':
        "import { createReactHarness } from '@study/testing/react'; createReactHarness();"
    });

    expect([...new Set(paths)]).toEqual([
      'apps/client/src/lib/api/raw.spec.tsx',
      'apps/client/src/pages/notes/harness.test.tsx'
    ]);
  }
);
