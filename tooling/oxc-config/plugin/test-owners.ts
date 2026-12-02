/** Workspace files that own the shared test API, named once for every test lint rule. */
import { BunPath } from '@effect/platform-bun';
import { Effect, Path } from 'effect';

const { dirname, resolve } = Effect.runSync(Effect.provide(Path.Path, BunPath.layer));

export function testFile(path: string): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path);
}

export function workspaceRoot(path: string): string {
  const marker = /\/(?:apps|packages|tooling)\//.exec(path);

  return marker ? path.slice(0, marker.index) : dirname(path);
}

export function workspaceFile(path: string, files: readonly string[]): boolean {
  const root = workspaceRoot(path);

  return files.some((file) => path === resolve(root, file));
}

const scenarioAliases: Record<string, string> = {
  'apps/client/src/test/scenarios.tsx': '#client/test/scenarios.tsx',
  'apps/server/test/testing/scenarios.ts': '#testing/scenarios'
};

/** The import alias a scenario owner publishes, or undefined for any other file. */
export function scenarioOwnerSource(path: string): string | undefined {
  return Object.entries(scenarioAliases).find(([file]) => workspaceFile(path, [file]))?.[1];
}

export function databaseScenarioOwnerPath(path: string): boolean {
  return workspaceFile(path, ['packages/db/test/scenarios.ts', 'packages/db/test/setup.ts']);
}

export function coreTestOwnerPath(path: string): boolean {
  return workspaceFile(path, ['packages/testing/test/vitest.test.ts']);
}

export function browserTestOwnerPath(path: string): boolean {
  return /\/apps\/client\/test\/e2e\/harness\/(?:index|testing|screenshots)\.ts$/.test(path);
}

/** Files that build on the test API itself: adapters, scenarios, harnesses and setup. */
export function testApiOwnerPath(path: string): boolean {
  return (
    path.includes('/packages/testing/src/') ||
    coreTestOwnerPath(path) ||
    databaseScenarioOwnerPath(path) ||
    scenarioOwnerSource(path) !== undefined ||
    browserTestOwnerPath(path) ||
    workspaceFile(path, ['apps/client/src/test/setup.ts', 'apps/server/test/testing/setup.ts'])
  );
}

/** Fixture owners and the tests that exercise fixture construction directly. */
export function fixtureOwnerPath(path: string): boolean {
  return workspaceFile(path, [
    'apps/server/test/testing/fixture.ts',
    'apps/server/test/testing/fixture.test.ts',
    'apps/server/test/testing/automatic-fixture-scenario.ts',
    'apps/server/test/server/database-ownership.test.ts',
    'packages/db/test/testing.test.ts',
    'packages/db/test/db.test.ts',
    'packages/db/test/snapshot-reference.test.ts',
    'packages/db/test/pages.test.ts',
    'packages/testing/test/resources.test.ts',
    'packages/testing/test/process.test.ts',
    'packages/testing/test/react.test.ts'
  ]);
}
