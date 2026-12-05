/** Workspace files that own the shared test API, named once for every test lint rule. */
export function testFile(path: string): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path);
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
  return workspaceFile(path, ['packages/db/test/scenarios.ts', 'packages/db/test/setup.ts']);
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
    browserTestOwnerPath(path) ||
    workspaceFile(path, ['apps/client/src/test/scenarios.tsx', 'apps/client/src/test/setup.ts'])
  );
}

/** Fixture owners and the tests that exercise fixture construction directly. */
export function fixtureOwnerPath(path: string): boolean {
  return workspaceFile(path, [
    'packages/db/test/testing.test.ts',
    'packages/db/test/db.test.ts',
    'packages/db/test/snapshot-reference.test.ts',
    'packages/db/test/pages.test.ts',
    'packages/testing/test/resources.test.ts',
    'packages/testing/test/process.test.ts',
    'packages/testing/test/react.test.ts'
  ]);
}
