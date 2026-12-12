import { resolveRelative, withoutExtension } from './application-layout.ts';

/** Workspace files that own native test fixtures and shared setup. */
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
  return workspaceFile(path, ['packages/server/test/database/database.fixture.ts']);
}

/** A journey uses the Playwright test extended by the application's public fixture entry point. */
export function browserHarnessEntry(filename: string, source: string): boolean {
  return (
    source.startsWith('.') &&
    withoutExtension(resolveRelative(filename.replaceAll('\\', '/'), source)).endsWith(
      '/packages/client/test/e2e/harness/index'
    )
  );
}

export function nativeTestSource(filename: string, source: string): boolean {
  if (
    /^(?:vitest|vite-plus\/test|bun:test|playwright\/test|@playwright\/test|@study\/tooling\/testing\/unit)$/.test(
      source
    )
  )
    return true;

  if (/^#client\/test\/scenarios(?:\.tsx)?$/.test(source) || browserHarnessEntry(filename, source))
    return true;

  return (
    source.startsWith('.') &&
    withoutExtension(resolveRelative(filename.replaceAll('\\', '/'), source)).endsWith(
      '/packages/client/src/test/scenarios'
    )
  );
}

/** Files that build on the test API itself: adapters, scenarios, harnesses and setup. */
export function testApiOwnerPath(path: string): boolean {
  return (
    databaseScenarioOwnerPath(path) ||
    path.includes('/packages/client/test/e2e/harness/') ||
    workspaceFile(path, [
      'packages/client/src/test/scenarios.tsx',
      'packages/client/src/test/setup.ts'
    ])
  );
}

/** Fixture owners and the tests that exercise fixture construction directly. */
export function fixtureOwnerPath(path: string): boolean {
  return workspaceFile(path, [
    'packages/server/test/database/test-database.ts',
    'packages/server/test/database/testing.test.ts',
    'packages/server/test/database/backup.test.ts',
    'packages/server/test/database/schema.test.ts',
    'packages/server/test/database/constraints.test.ts',
    'packages/server/test/database/db.test.ts',
    'packages/server/test/database/snapshot-reference.test.ts',
    'packages/server/test/database/pages.test.ts',
    'packages/server/test/testing/support/resources.test.ts',
    'packages/server/test/testing/support/process.test.ts'
  ]);
}
