/** Workspace files that own the shared test API, named once for every test lint rule. */
export function testFile(path: string): boolean {
  return /\.(?:test|(?:e2e-)?spec)\.[cm]?[jt]sx?$/.test(path);
}

function workspaceRoot(path: string): string {
  const marker = /\/(?:apps|packages|tooling)\//.exec(path);

  return marker ? path.slice(0, marker.index) : path.slice(0, path.lastIndexOf('/'));
}

function workspaceFile(path: string, files: readonly string[]): boolean {
  const root = workspaceRoot(path);

  return files.some((file) => path === `${root}/${file}`);
}

function databaseScenarioOwnerPath(path: string): boolean {
  return workspaceFile(path, [
    'apps/server/test/database/scenarios.ts',
    'apps/server/test/database/setup.ts'
  ]);
}

function coreTestOwnerPath(path: string): boolean {
  return workspaceFile(path, ['packages/testing/test/vitest.test.ts']);
}

function browserTestOwnerPath(path: string): boolean {
  return /\/apps\/client\/test\/e2e\/harness\/(?:index|testing|screenshots)\.ts$/.test(path);
}

/** Files that build on the test API itself: adapters, scenarios, harnesses and setup. */
export function testApiOwnerPath(path: string): boolean {
  return (
    path.includes('/packages/testing/src/') ||
    coreTestOwnerPath(path) ||
    databaseScenarioOwnerPath(path) ||
    workspaceFile(path, [
      'apps/client/src/test/scenarios.tsx',
      'apps/server/test/testing/scenarios.ts'
    ]) ||
    browserTestOwnerPath(path) ||
    workspaceFile(path, ['apps/client/src/test/setup.ts', 'apps/server/test/testing/setup.ts'])
  );
}

/** Fixture owners and the tests that exercise fixture construction directly. */
export function fixtureOwnerPath(path: string): boolean {
  return workspaceFile(path, [
    'apps/server/test/database/test-database.ts',
    'apps/server/test/database/testing.test.ts',
    'apps/server/test/database/backup.test.ts',
    'apps/server/test/database/schema.test.ts',
    'apps/server/test/database/constraints.test.ts',
    'apps/server/test/database/db.test.ts',
    'apps/server/test/database/snapshot-reference.test.ts',
    'apps/server/test/database/pages.test.ts',
    'packages/testing/test/resources.test.ts',
    'packages/testing/test/process.test.ts',
    'packages/testing/test/react.test.ts'
  ]);
}
