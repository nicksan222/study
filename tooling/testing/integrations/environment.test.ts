/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies isolated integration build inputs without starting provider software.     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Excludes dependencies and credentials while preserving authored files.                 │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ These filesystem checks use isolated temporary outputs and never connect to Docker.      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { test } from '@study/tooling/testing/unit';

import { buildContext } from './environment.ts';
import { fs, path } from './filesystem.ts';

test('default build context resolves the workspace from the server package', async ({ expect }) => {
  const serverRoot = path.resolve(import.meta.dirname, '../../../packages/server');
  const previousDirectory = process.cwd();

  try {
    process.chdir(serverRoot);
    await using context = await buildContext();

    expect(await Bun.file(path.join(context.path, 'package.json')).json()).toMatchObject({
      name: 'study-workspace'
    });
    expect(
      await Bun.file(path.join(context.path, 'packages/client/package.json')).json()
    ).toMatchObject({
      name: '@study/client'
    });
    expect(await fs.exists(path.join(context.path, 'bun.lock'))).toBe(true);
  } finally {
    process.chdir(previousDirectory);
  }
});

test('build contexts preserve sources below a dist parent and omit secrets and dependencies', async ({
  temporaryDirectory,
  expect
}) => {
  await using temporary = await temporaryDirectory({ prefix: 'study-build-context-' });
  const root = path.join(temporary.path, 'dist', 'checkout');
  const adapter = 'packages/server/src/integrations/providers/obsidian/support/adapter.ts';

  for (const file of [
    'package.json',
    'bun.lock',
    'vite.config.ts',
    'packages/server/package.json',
    'packages/client/package.json',
    'packages/client/src/main.tsx',
    'apps/desktop/package.json',
    'apps/web/package.json',
    'apps/docs/package.json',
    'tooling/package.json',
    'packages/localization/package.json',
    adapter,
    'packages/server/src/integrations/.env.secret',
    'packages/server/node_modules/dep/index.js',
    'tooling/.turbo/turbo-test.log',
    'tooling/test-results/run/trace.zip',
    'packages/server/test/database/coverage/report.json',
    'packages/server/test/database/.fallow/cache',
    'packages/server/test/database/__pycache__/fixture.pyc'
  ]) {
    const target = path.join(root, file);

    await fs.makeDirectory(path.dirname(target));
    await Bun.write(target, file);
  }

  await using context = await buildContext(root);

  expect(await Bun.file(path.join(context.path, adapter)).text()).toBe(adapter);
  expect(
    await fs.exists(path.join(context.path, 'packages/server/src/integrations/.env.secret'))
  ).toBe(false);
  expect(await fs.exists(path.join(context.path, 'packages/server/node_modules'))).toBe(false);

  for (const omitted of [
    'packages/client/src/main.tsx',
    'tooling/.turbo',
    'tooling/test-results',
    'packages/server/test/database/coverage',
    'packages/server/test/database/.fallow',
    'packages/server/test/database/__pycache__'
  ])
    expect(await fs.exists(path.join(context.path, omitted))).toBe(false);

  expect(await fs.exists(path.join(context.path, 'bun.lock'))).toBe(true);
});

test('the integration install layer contains every locked workspace manifest', async ({
  expect
}) => {
  const root = new URL('../../../', import.meta.url);
  const lock = Bun.JSON5.parse(await Bun.file(new URL('bun.lock', root)).text()) as {
    workspaces: Record<string, unknown>;
  };
  await using context = await buildContext();

  for (const workspace of Object.keys(lock.workspaces)) {
    const manifest = path.join(context.path, workspace, 'package.json');

    expect(await Bun.file(manifest).exists(), manifest).toBe(true);
  }
});
