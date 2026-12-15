/** Keeps test resources, runner policy, and asynchronous observation in their owning layers. */

import { defineRule } from 'vite-plus/lint/plugins';

import { databasePrimitive } from '../application-layout.ts';
import { importedValue, moduleEdges } from '../architecture-imports.ts';
import {
  binding,
  imported,
  memberName,
  nestedRegistration,
  stringLiteral
} from '../lexical-bindings.ts';
import { resolveValue } from '../module-values.ts';
import { bunOperation, namespaceImport } from '../process-operations.ts';
import { fixtureOwnerPath, nativeTestSource, testApiOwnerPath, testFile } from '../test-owners.ts';

/** Application server specs run under the plain Vitest runner with their own fixtures. */
const applicationServerSpec = /\/packages\/server\/(?:src\/.+\.spec|test\/app\.spec)\.ts$/;

function importedCall(context: any, node: any, source: RegExp, name: string): boolean {
  const value = resolveValue(context, node);

  return Boolean(
    value &&
    (imported(context, value, source, name) ||
      (memberName(value) === name &&
        namespaceImport(context, resolveValue(context, value.object), source)))
  );
}

function localPolicy(context: any, node: any): boolean {
  if (importedCall(context, node, /^@testing-library\/(?:react|dom)$/, 'configure')) return true;

  const callee = resolveValue(context, node);

  return (
    callee?.type === 'MemberExpression' &&
    memberName(callee) === 'setConfig' &&
    importedCall(context, callee.object, /^(?:vite-plus\/test|vitest)$/, 'vi')
  );
}

function insideLoop(node: any): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (
      [
        'WhileStatement',
        'DoWhileStatement',
        'ForStatement',
        'ForOfStatement',
        'ForInStatement'
      ].includes(parent.type)
    )
      return true;

    if (
      ['FunctionExpression', 'ArrowFunctionExpression', 'FunctionDeclaration'].includes(
        parent.type
      ) &&
      !promiseExecutor(parent)
    )
      return false;
  }

  return false;
}

/** The executor of `new Promise(...)`, which runs where the promise is created. */
function promiseExecutor(fn: any): boolean {
  return (
    fn.parent?.type === 'NewExpression' &&
    fn.parent.callee.type === 'Identifier' &&
    fn.parent.callee.name === 'Promise'
  );
}

function nativeRegistration(context: any, registration: any): boolean {
  return (
    registration &&
    nativeTestSource(context.filename, registration.source) &&
    /^(?:test|it)(?:\.(?:each|for|only|skip|todo|concurrent|sequential))*$/.test(registration.name)
  );
}

function callbackOwner(node: any): any {
  let owner = node.parent;

  while (
    owner &&
    !['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(owner.type)
  )
    owner = owner.parent;

  return owner;
}

function registrationCallee(owner: any): any {
  if (owner?.parent?.type !== 'CallExpression') return undefined;

  let callee = owner.parent.callee;
  const invokedBuilder = callee?.type === 'CallExpression';

  while (callee?.type === 'CallExpression') callee = callee.callee;

  return invokedBuilder && memberName(callee) === 'extend' ? callee.object : callee;
}

function directTestBody(context: any, node: any): boolean {
  const callee = registrationCallee(callbackOwner(node));

  if (!callee) return false;

  const registration = importedValue(context, callee);

  return nativeRegistration(context, registration);
}

function directDatabaseOpen(context: any, node: any): boolean {
  const value = importedValue(context, node);

  return (
    value?.name === 'Db.open' &&
    (databasePrimitive(context.filename, value.source) ||
      /\/core\/database\/(?:db|index)\.ts$/.test(value.source))
  );
}

function databaseFixture(context: any, node: any): boolean {
  return importedValue(context, node)?.name === 'createTestDatabase';
}

function testModulePath(path: string): boolean {
  return /\.(?:test|spec|stub)\.[cm]?[jt]sx?$|\/(?:test|tests)\/(?:testing|support|fixtures)(?:\/|[.])|\/src\/(?:test|testing)\/|\/test\/e2e\/harness\/|test-(?:support|utils|helper)s?/.test(
    path
  );
}

const testOnlyPackage = /^(?:@testing-library\/|@study\/[^/]+\/(?:[^/]+\/)*testing(?:\/|$))/;

function checkEdge(context: any, node: any, source: string | null, typeOnly: boolean): void {
  if (source === null) return;

  const path = context.filename.replaceAll('\\', '/');

  if (
    !testModulePath(path) &&
    !testApiOwnerPath(path) &&
    path.includes('/src/') &&
    (testOnlyPackage.test(source) || /(?:^|\/)test-database\.ts$/.test(source))
  )
    context.report({ node, messageId: 'fixtureImport' });

  if (!typeOnly && /^(?:vite-plus\/test\/node|vitest\/node)$/.test(source))
    context.report({ node, messageId: 'runner' });
}

function checkFixtureOwnership(context: any, node: any): void {
  if (!databaseFixture(context, node.callee) || !directTestBody(context, node)) return;

  const declaration = node.parent?.type === 'AwaitExpression' ? node.parent.parent : node.parent;

  if (
    declaration?.type !== 'VariableDeclarator' ||
    declaration.parent.type !== 'VariableDeclaration' ||
    declaration.parent.kind !== 'await using'
  )
    context.report({ node, messageId: 'ownership' });
}

function checkObservation(context: any, node: any, operation: string | undefined): void {
  const timer =
    node.callee.type === 'Identifier' &&
    node.callee.name === 'setTimeout' &&
    !binding(context, node.callee)?.defs.length;

  if (operation === 'sleep' || (timer && insideLoop(node)))
    context.report({ node, messageId: 'polling' });
}

function checkResources(context: any, node: any): void {
  const operation = bunOperation(context, node.callee);

  if (operation === 'spawn' || operation === 'spawnSync')
    context.report({ node, messageId: 'resource' });

  checkObservation(context, node, operation);
}

function checkNestedRegistration(context: any, node: any): void {
  if (nativeRegistration(context, importedValue(context, node.callee)) && nestedRegistration(node))
    context.report({ node, messageId: 'registration' });
}

function checkTestCall(context: any, node: any, fixtureOwner: boolean): void {
  if (
    !fixtureOwner &&
    (directDatabaseOpen(context, node.callee) || databaseFixture(context, node.callee))
  )
    context.report({ node, messageId: 'fixtureAcquisition' });

  checkFixtureOwnership(context, node);
  checkResources(context, node);

  if (localPolicy(context, node.callee)) context.report({ node, messageId: 'policy' });
}

function runtimeImport(node: any, source: string | undefined): boolean {
  return (
    node.type === 'ImportDeclaration' &&
    node.source.value === source &&
    node.importKind !== 'type' &&
    (node.specifiers.length === 0 ||
      node.specifiers.some((specifier: any) => specifier.importKind !== 'type'))
  );
}

/** Report each runtime import of a subject that a native non-hoisted mock replaces. */
function staticMockSubjects(context: any): (node: any) => void {
  const reported = new Set<any>();

  return (node) => {
    const mock = importedValue(context, node.callee);

    if (!mock || !/^(?:vite-plus\/test|vitest)$/.test(mock.source) || mock.name !== 'vi.doMock')
      return;

    const subject = node.arguments[0];
    const source = stringLiteral(subject?.type === 'ImportExpression' ? subject.source : subject);

    for (const statement of context.sourceCode.ast.body) {
      if (!runtimeImport(statement, source) || reported.has(statement)) continue;

      reported.add(statement);
      context.report({ node: statement, messageId: 'staticMockSubject' });
    }
  };
}

export default defineRule({
  meta: {
    type: 'problem',
    messages: {
      resource: 'Use an owned process fixture or shared scoped resource helper.',
      fixtureImport:
        'Test fixtures and Testing Library belong in test files and their setup modules.',
      fixtureAcquisition:
        'Acquire database and server test resources through their owned fixtures.',
      ownership:
        'Acquire disposable fixtures with await using so failed setup and assertions release their resources.',
      polling: 'Use native waitFor or expect.poll instead of sleep loops.',
      policy: 'Configure test runners and async budgets in shared test setup.',
      runner: 'Programmatic test runners belong in tooling/testing.',
      registration:
        'Register tests directly with the native runner instead of a custom test wrapper.',
      staticMockSubject:
        'A subject replaced by vi.doMock must be dynamically imported after registration.'
    }
  },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');
    const actualTest = testFile(path);

    if ((path.includes('/tooling/testing/') && !actualTest) || applicationServerSpec.test(path))
      return {};

    const apiOwner = testApiOwnerPath(path) || fixtureOwnerPath(path);
    const test = testModulePath(path);
    const edges = moduleEdges(context, (node, source, typeOnly) =>
      checkEdge(context, node, source, typeOnly)
    );
    const mockSubjects = staticMockSubjects(context);

    return {
      ...edges,
      CallExpression(node) {
        edges.CallExpression(node);
        checkNestedRegistration(context, node);

        if (!actualTest) return;

        checkTestCall(context, node, apiOwner);
        mockSubjects(node);
      },
      TaggedTemplateExpression(node) {
        if (
          test &&
          /\bmktemp\b/.test(node.quasi.quasis.map((part: any) => part.value.cooked ?? '').join(' '))
        )
          context.report({ node, messageId: 'resource' });
      }
    };
  }
});
