/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep test resources, waiting and runner policy in shared tooling.                  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents local process ownership, sleep-based waiting, temporary shell resources and     │
 * │ runner configuration in tests. Shared testing owners are exempt; runner imports and      │
 * │ custom test namespace wrappers are restricted beyond test files too. Specs under         │
 * │ apps/client/src/lib/api may import the shared React harness from @study/testing/react.   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // example.test.ts                                                                     │
 * │   import { test } from '@study/testing';                                                 │
 * │   test.spawnTestProcess(['bun', 'server.ts']);                                           │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // example.test.ts                                                                     │
 * │   Bun.spawn(['bun', 'server.ts']);                                                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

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
import { fixtureOwnerPath, testApiOwnerPath, testFile } from '../test-owners.ts';

/** Application server specs run under the plain Vitest runner with their own fixtures. */
const applicationServerSpec = /\/apps\/server\/(?:src\/.+\.(?:e2e-)?spec|test\/app\.e2e-spec)\.ts$/;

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

function canonicalTestBody(registration: any): boolean {
  return (
    registration?.source === '@study/testing' &&
    /^test\.(?:unit|server|browser)\.stable(?:\.|$)/.test(registration.name)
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

  return canonicalTestBody(registration);
}

function disposableFixture(context: any, node: any): boolean {
  const value = importedValue(context, node);

  if (!value) return false;

  return (
    ['createTestDatabase', 'createServerFixture', 'createServerTest'].includes(value.name) ||
    (value.name === 'App.open' && value.source.includes('server'))
  );
}

function directDatabaseOpen(context: any, node: any): boolean {
  const value = importedValue(context, node);

  return value?.name === 'Db.open' && /\/core\/database\/(?:db|index)\.ts$/.test(value.source);
}

function directTestFixtureApi(context: any, node: any): boolean {
  const value = importedValue(context, node);

  return (
    value?.source === '@study/testing' &&
    ['test.createTestDatabase', 'test.createServerFixture'].includes(value.name)
  );
}

function testModulePath(path: string): boolean {
  return /\.(?:test|spec)\.[cm]?[jt]sx?$|\/(?:test|tests)\/(?:testing|support|fixtures)(?:\/|[.])|\/src\/(?:test|testing)\/|\/test\/e2e\/harness\/|test-(?:support|utils|helper)s?/.test(
    path
  );
}

function privateTestFacet(source: string): boolean {
  return (
    source.startsWith('@testing-library/') ||
    /^@study\/[^/]+\/(?:[^/]+\/)*testing(?:\/|$)/.test(source) ||
    source.startsWith('@study/testing/')
  );
}

type Edge = {
  path: string;
  test: boolean;
  actualTest: boolean;
  apiOwner: boolean;
  source: string | null;
  typeOnly: boolean;
};

/** Specs of the client's server-access layer mount hooks through the shared React harness. */
const clientApiSpec = /\/apps\/client\/src\/lib\/api\/[^/]+\.spec\.tsx$/;

function checkEdge(context: any, node: any, edge: Edge): void {
  const { path, test, source, typeOnly } = edge;

  if (source === null) return;

  if (
    !test &&
    path.includes('/src/') &&
    (/^@study\/(?:contracts\/(?:react\/)?testing|server\/testing(?:\/.*)?)$/.test(source) ||
      /(?:^|\/)test-database\.ts$/.test(source))
  )
    context.report({ node, messageId: 'fixtureImport' });

  checkTestFixtureEdge(context, node, edge, source);

  if (!typeOnly && /^(?:vite-plus\/test\/node|vitest\/node)$/.test(source))
    context.report({ node, messageId: 'runner' });
}

/** Tests outside the API owners reach rendering and private fixtures through callback fixtures. */
function checkTestFixtureEdge(context: any, node: any, edge: Edge, source: string): void {
  if (!edge.actualTest || edge.apiOwner) return;

  if (source === '@study/server/testing/seed' && edge.path.includes('/tooling/scripts/seed/'))
    return;

  if (clientApiSpec.test(edge.path)) {
    if (/^(?:@testing-library\/(?:react|dom|user-event))$/.test(source))
      context.report({ node, messageId: 'fixtureImport' });

    return;
  }

  if (
    /^(?:@testing-library\/(?:react|dom|user-event)|#client\/test\/render-in-router(?:\.[jt]sx?)?)$/.test(
      source
    )
  )
    context.report({ node, messageId: 'fixtureImport' });

  if (!edge.typeOnly && privateTestFacet(source))
    context.report({ node, messageId: 'fixtureImport' });
}

function checkFixtureOwnership(context: any, node: any): void {
  if (!disposableFixture(context, node.callee) || !directTestBody(context, node)) return;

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

function checkPublicExpectation(context: any, node: any): void {
  const called = importedValue(context, node.callee);

  if (
    ((called?.source === '@study/testing' && called.name === 'test.expect') ||
      isFixtureHelperCall(context, node, 'expect')) &&
    node.arguments.length > 2
  )
    context.report({ node, messageId: 'expectArguments' });
}

function checkNestedRegistration(context: any, node: any): void {
  const registration = importedValue(context, node.callee);

  if (
    registration?.source === '@study/testing' &&
    /^test\.(?:unit|server|browser)\.stable$/.test(registration.name) &&
    nestedRegistration(node)
  )
    context.report({ node, messageId: 'registration' });
}

function checkTestCall(context: any, node: any, fixtureOwner: boolean): void {
  const operation = importedValue(context, node.callee);

  if (
    operation?.source === '@study/testing' &&
    /^test\.(?:vi\.)?(?:mock|doMock|unmock|doUnmock|hoisted|resetModules)$/.test(operation.name)
  )
    context.report({ node, messageId: 'scopedMock' });

  if (
    !fixtureOwner &&
    (directDatabaseOpen(context, node.callee) ||
      disposableFixture(context, node.callee) ||
      directTestFixtureApi(context, node.callee))
  )
    context.report({ node, messageId: 'fixtureAcquisition' });

  checkFixtureOwnership(context, node);
  checkResources(context, node);

  if (localPolicy(context, node.callee)) context.report({ node, messageId: 'policy' });
}

const testHook = /^test\.(?:unit|server|browser)\.(?:beforeEach|afterEach)$/;

/** A test body or hook callback receives its fixtures as the first parameter, after case data for `.for`. */
function testCallbackFixtures(
  context: any,
  callback: any
): { name: string; parameter: any } | undefined {
  const registration = importedValue(context, registrationCallee(callback));
  const name: string = registration?.name ?? '';

  if (!canonicalTestBody(registration) && !testHook.test(name)) return undefined;

  return { name, parameter: callback.params?.[name.endsWith('.for') ? 1 : 0] };
}

/** The fixture parameter of the nearest enclosing test body or hook. */
function enclosingFixtureParameter(context: any, node: any): any | undefined {
  for (let owner = callbackOwner(node); owner; owner = callbackOwner(owner)) {
    const fixtures = testCallbackFixtures(context, owner);

    if (fixtures) return fixtures.parameter;
  }

  return undefined;
}

function patternProvidesFixture(context: any, pattern: any, variable: any, name: string): boolean {
  return (
    pattern?.type === 'ObjectPattern' &&
    pattern.properties.some(
      (property: any) =>
        property.type === 'Property' &&
        (property.key.name ?? property.key.value) === name &&
        property.value.type === 'Identifier' &&
        binding(context, property.value) === variable
    )
  );
}

function followsFixtureAlias(
  context: any,
  declaration: any,
  parameter: any,
  name: string,
  seen: Set<any>
): boolean {
  return (
    declaration.id.type === 'Identifier' &&
    declaration.init?.type === 'Identifier' &&
    bindingProvidesFixture(context, declaration.init, parameter, name, seen)
  );
}

function destructuresFixture(
  context: any,
  declaration: any,
  parameter: any,
  variable: any,
  name: string
): boolean {
  if (parameter?.type !== 'Identifier' || declaration.id.type !== 'ObjectPattern') return false;

  return (
    declaration.init?.type === 'Identifier' &&
    binding(context, declaration.init) === binding(context, parameter) &&
    patternProvidesFixture(context, declaration.id, variable, name)
  );
}

function fixtureAliasDefinition(
  context: any,
  definition: any,
  parameter: any,
  variable: any,
  name: string,
  seen: Set<any>
): boolean {
  const declaration = definition.node;

  if (declaration?.type !== 'VariableDeclarator') return false;

  return (
    followsFixtureAlias(context, declaration, parameter, name, seen) ||
    destructuresFixture(context, declaration, parameter, variable, name)
  );
}

function bindingProvidesFixture(
  context: any,
  identifier: any,
  parameter: any,
  name: string,
  seen = new Set<any>()
): boolean {
  const variable = binding(context, identifier);

  if (!variable || seen.has(variable)) return false;

  seen.add(variable);

  return (
    patternProvidesFixture(context, parameter, variable, name) ||
    (variable.defs ?? []).some((definition: any) =>
      fixtureAliasDefinition(context, definition, parameter, variable, name, seen)
    )
  );
}

function isFixtureHelperCall(context: any, node: any, name: string): boolean {
  const parameter = enclosingFixtureParameter(context, node);

  if (!parameter) return false;

  if (node.callee.type === 'Identifier')
    return bindingProvidesFixture(context, node.callee, parameter, name);

  return (
    node.callee.type === 'MemberExpression' &&
    memberName(node.callee) === name &&
    node.callee.object.type === 'Identifier' &&
    parameter?.type === 'Identifier' &&
    binding(context, parameter) === binding(context, node.callee.object)
  );
}

function runtimeImport(node: any): boolean {
  return (
    node.importKind !== 'type' &&
    (node.specifiers.length === 0 ||
      node.specifiers.some((specifier: any) => specifier.importKind !== 'type'))
  );
}

/** Report each runtime import of a subject that a test callback registers with its mock fixture. */
function staticMockSubjects(context: any): (node: any) => void {
  const reported = new Set<any>();

  return (node) => {
    if (!isFixtureHelperCall(context, node, 'mock')) return;

    const source = stringLiteral(node.arguments[0]);

    for (const statement of context.sourceCode.ast.body) {
      if (
        statement.type !== 'ImportDeclaration' ||
        statement.source.value !== source ||
        !runtimeImport(statement) ||
        reported.has(statement)
      )
        continue;

      reported.add(statement);
      context.report({ node: statement, messageId: 'staticMockSubject' });
    }
  };
}

const testNamespaceMembers = new Set([
  'unit',
  'server',
  'browser',
  'stable',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
  'describe'
]);

function testNamespace(context: any, node: any): boolean {
  const value = importedValue(context, node);

  return value?.source === '@study/testing' && value.name === 'test';
}

function checkNamespaceMember(context: any, node: any, member: unknown): void {
  if (typeof member === 'string' && member && !testNamespaceMembers.has(member))
    context.report({ node, messageId: 'testHelperFixture' });
}

function opaqueFixtures(context: any, node: any): void {
  context.report({ node, messageId: 'opaqueTestFixtures' });
}

function checkTestNamespaceDestructure(context: any, node: any): void {
  if (node.id?.type !== 'ObjectPattern' || !testNamespace(context, node.init)) return;

  for (const property of node.id.properties) {
    if (property.type === 'RestElement') opaqueFixtures(context, property);
    else if (property.type === 'Property')
      checkNamespaceMember(context, property, property.key.name ?? property.key.value);
  }
}

function checkOpaqueFixtureParameter(context: any, node: any): void {
  const fixtures = testCallbackFixtures(context, node);

  // Native each callbacks receive case data, not the test fixture object.
  if (!fixtures || fixtures.name.endsWith('.each')) return;

  const { parameter } = fixtures;

  if (
    parameter &&
    (parameter.type !== 'ObjectPattern' ||
      parameter.properties.some((property: any) => property.type === 'RestElement'))
  )
    opaqueFixtures(context, parameter);
}

/** Test-body helpers come from callback fixtures, outside the files that own the test API. */
function testHelperFixtureVisitors(context: any) {
  const opaqueParameter = (node: any) => checkOpaqueFixtureParameter(context, node);

  return {
    MemberExpression(node: any) {
      if (testNamespace(context, node.object))
        checkNamespaceMember(context, node, memberName(node));
    },
    ArrowFunctionExpression: opaqueParameter,
    FunctionExpression: opaqueParameter,
    SpreadElement(node: any) {
      if (testNamespace(context, node.argument)) opaqueFixtures(context, node);
    },
    VariableDeclarator: (node: any) => checkTestNamespaceDestructure(context, node)
  };
}

export default defineRule({
  meta: {
    type: 'problem',
    messages: {
      resource:
        'Use @study/testing resource and process helpers; Vitest owns processes through @study/testing/vitest.',
      fixtureImport:
        'Use the test namespace for application test setup and helpers; reserve testing facets for their owners.',
      fixtureAcquisition:
        'Acquire database and server test resources through lazy test callback fixtures, not direct constructors or namespace helpers.',
      ownership:
        'Acquire disposable fixtures with await using so failed setup and assertions release their resources.',
      polling:
        'Use native waitFor or expect.poll through the shared testing policy, not sleep loops.',
      policy:
        'Configure test runners and async budgets in the shared testing tooling, not individual tests.',
      runner: 'Test runners belong in tooling/testing; author ordinary tests with @study/testing.',
      registration:
        'Use the provided test registrations and native each/extend APIs instead of a custom test wrapper.',
      expectArguments:
        'Pass at most an assertion subject and one diagnostic message to the callback expect fixture.',
      scopedMock:
        'Request mock through the test callback parameters, register the mock there, and dynamically import its subject. Module mocks must not use test.mock, hoisting, or test.vi.',
      staticMockSubject:
        'A subject registered with the callback mock fixture must be dynamically imported after mock registration, not statically imported.',
      testHelperFixture:
        'Request test-body helpers through callback fixture parameters; reserve the test namespace for registrations, hooks, classification and describe.',
      opaqueTestFixtures:
        'Do not collect test fixture helpers through an opaque rest or spread; destructure each required helper explicitly.'
    }
  },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');
    const actualTest = testFile(path);

    if (
      path.includes('/packages/testing/src/') ||
      (path.includes('/tooling/testing/') && !actualTest) ||
      applicationServerSpec.test(path)
    )
      return {};

    const apiOwner = testApiOwnerPath(path) || fixtureOwnerPath(path);
    const test = testModulePath(path);
    const edges = moduleEdges(context, (node, source, typeOnly) =>
      checkEdge(context, node, { path, test, actualTest, apiOwner, source, typeOnly })
    );
    const mockSubjects = staticMockSubjects(context);

    return {
      ...edges,
      ...(test && !apiOwner ? testHelperFixtureVisitors(context) : {}),
      CallExpression(node) {
        edges.CallExpression(node);
        checkPublicExpectation(context, node);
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
