/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keeps assertions on test-runner APIs and test runners out of production modules.   │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Imports, reexports and loader edges to assert/node:assert, including strict variants, in │
 * │ any file. Runtime imports of supported test runners are limited to test/spec/stub        │
 * │ files, test/tests folders and the shared testing owners; type-only imports are           │
 * │ allowed.                                                                                 │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/test/example.test.ts                                                    │
 * │   import { expect } from 'vite-plus/test';                                               │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import assert from 'node:assert/strict';                                               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';
import { nativeTestSource } from '../test-owners.ts';

function testRunnerConfigOwner(filename: string): boolean {
  return (
    (filename.endsWith('/vite.config.ts') && !/\/(?:apps|packages|tooling)\//.test(filename)) ||
    /\/(?:packages\/client|apps\/[^/]+)\/playwright\.config\.ts$/.test(filename)
  );
}

function testRunnerOwner(filename: string): boolean {
  return (
    filename.includes('/tooling/testing/') ||
    filename.includes('/tooling/oxc-config/') ||
    testRunnerConfigOwner(filename)
  );
}

function runnerImport(
  filename: string,
  test: boolean,
  typeOnly: boolean,
  source: string | null
): boolean {
  return (
    source !== null &&
    !test &&
    !typeOnly &&
    !testRunnerOwner(filename) &&
    (nativeTestSource(filename, source) || source === '@study/server/testing/support')
  );
}

function checkImport(
  context: any,
  filename: string,
  test: boolean,
  node: any,
  source: string | null,
  typeOnly: boolean
): void {
  if (source && /^(?:node:)?assert(?:\/strict)?$/.test(source))
    context.report({ node, message: 'Use test runner assertions instead of node:assert.' });
  else if (runnerImport(filename, test, typeOnly, source))
    context.report({ node, message: 'Test runners must not be imported by production modules.' });
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');
    const test = /\.(?:test|spec|stub)\.[cm]?[jt]sx?$|\/(?:test|tests)\//.test(filename);

    return moduleEdges(context, (node, source, typeOnly) =>
      checkImport(context, filename, test, node, source, typeOnly)
    );
  }
});
