/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep test classification visible at every registration.                            │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents raw, aliased, hidden or conditionally disabled test registrations outside the   │
 * │ canonical adapters.                                                                      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { test } from '@study/testing';                                                 │
 * │   test.unit.stable('reads a note', () => {});                                            │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { test } from 'vite-plus/test';                                                 │
 * │   test('reads a note', () => {});                                                        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { BunPath } from '@effect/platform-bun';
import { Effect, Path } from 'effect';
import { defineRule } from 'vite-plus/lint/plugins';

import { importedValue, moduleEdges } from '../architecture-imports.ts';
import {
  binding,
  constantDeclarator,
  enterNode,
  memberName,
  nestedRegistration,
  stringLiteral
} from '../lexical-bindings.ts';
import {
  browserTestOwnerPath,
  coreTestOwnerPath,
  databaseScenarioOwnerPath,
  scenarioOwnerSource,
  testApiOwnerPath,
  testFile,
  workspaceFile,
  workspaceRoot
} from '../test-owners.ts';

const { dirname, resolve } = Effect.runSync(Effect.provide(Path.Path, BunPath.layer));

const runners =
  /^(?:node:test|test|vitest|vite-plus\/test|playwright\/test|@playwright\/test|@jest\/globals|bun:test)$/;

const rawNames = new Set(['test', 'it', 'fit', 'xit', 'xtest', 'ftest']);

const environments = new Set(['unit', 'server', 'browser']);

/** Hooks and modifiers that belong under an environment namespace, not on `test` itself. */
const hookMembers = new Set([
  'describe',
  'suite',
  'beforeEach',
  'afterEach',
  'beforeAll',
  'afterAll',
  'each',
  'for',
  'concurrent',
  'skip',
  'only'
]);

const scenarioModules = new Set(['#client/test/scenarios.tsx', '#testing/scenarios']);

const forbidden = new Set([
  'only',
  'skip',
  'todo',
  'skipIf',
  'runIf',
  'fails',
  'failing',
  'fail',
  'fixme'
]);

const adapterFiles = [
  'packages/testing/src/vitest.ts',
  'packages/testing/src/mock.ts',
  'packages/testing/src/playwright.ts',
  'packages/testing/src/react/setup.ts',
  'apps/client/test/e2e/harness/index.ts',
  'vite.config.ts',
  'apps/client/playwright.config.ts'
];

const messages = {
  registration: 'Register tests with the canonical test namespace and classification.',
  loadedRegistration:
    'Import classified tests directly through their public alias; do not reexport or dynamically load registrations.',
  namedImport:
    'Import classified test functions by their explicit names; aliases and namespaces hide their intent.',
  scenarioImport:
    'Import test registrations from the public @study/testing facade, not scenario modules.',
  relativeImport:
    'Import the public test API through @study/testing; relative paths are forbidden.',
  facade: 'Import test registrations and helpers from the public @study/testing facade.',
  staticNamespace: 'Import the test namespace statically from @study/testing.',
  canonicalOwner: 'Import the test namespace from the canonical owner for this test file.',
  canonicalName: 'Import the test namespace by its canonical name from @study/testing.',
  namespaceAlias: 'Use the test namespace directly; do not alias or pass it around.',
  environment: 'Classified tests must use test.unit, test.server or test.browser.',
  hookEnvironment: 'Test hooks and modifiers must use an explicit environment namespace.',
  modifierAlias: 'Do not alias test modifiers; keep their classification visible.',
  disabled: 'Classified tests cannot be focused, skipped, pending or inverted.',
  runtimeSubtest:
    'Declare classified tests during suite collection instead of registering runtime subtests.',
  runtimeExtraction:
    'Declare classified tests during suite collection instead of extracting runtime test methods.',
  scenarioStarter:
    'Register scenario tests through their exact named starter import; namespaces and aliases are forbidden.',
  hiddenWrapper: 'Register tests directly; do not hide them in local wrapper functions.',
  storedWrapper:
    'Register tests directly with the canonical starter; do not store named scenario wrappers.',
  calledWrapper:
    'Register tests directly with the canonical starter; do not call a stored scenario wrapper.'
};

type Scope = {
  context: any;
  filename: string;
  report(node: any, id?: keyof typeof messages): void;
};

function importName(node: any): string | undefined {
  return node.imported?.name ?? node.imported?.value ?? node.local?.name;
}

function root(node: any): any {
  return node?.type === 'MemberExpression' ? root(node.object) : node;
}

function definitionOf(context: any, node: any): any {
  return binding(context, node)?.defs[0]?.node;
}

// Owners may import the private `baseTest`; core and database owners may also take `test`.
function ownerPrivateTestImport(filename: string, source: string, localName: string): boolean {
  const privateTest = coreTestOwnerPath(filename) || databaseScenarioOwnerPath(filename);
  const owner =
    privateTest || scenarioOwnerSource(filename) !== undefined || browserTestOwnerPath(filename);

  return (
    owner &&
    source === '@study/testing/vitest' &&
    (localName === 'baseTest' || (privateTest && localName === 'test'))
  );
}

function adapterRegistration(filename: string, source: string, specifier: any): boolean {
  return (
    importName(specifier) === 'test' &&
    (ownerPrivateTestImport(filename, source, specifier.local.name) || source === '@study/testing')
  );
}

/** The `test` binding is an import from the canonical owner for this file. */
function approved({ context, filename }: Scope, node: any): boolean {
  const definition = definitionOf(context, node);

  if (definition?.type !== 'ImportSpecifier' || definition.parent?.type !== 'ImportDeclaration')
    return false;

  return adapterRegistration(filename, definition.parent.source.value, definition);
}

/** The dotted path of an imported value, such as `['test', 'unit', 'stable']`. */
function importedPath(context: any, node: any): (string | undefined)[] {
  return importedValue(context, node)?.name.split('.') ?? [];
}

/** `test.<environment>.stable` from the canonical import. */
function classification(scope: Scope, node: any): boolean {
  if (!node) return false;

  const [rootName, environment, method, ...rest] = importedPath(scope.context, node);

  return (
    rest.length === 0 &&
    rootName === 'test' &&
    environments.has(environment!) &&
    method === 'stable' &&
    approved(scope, root(node))
  );
}

function testContext(scope: Scope, node: any, seen = new Set<any>()): boolean {
  if (!enterNode(node, seen) || node.type !== 'Identifier') return false;

  const definition = binding(scope.context, node)?.defs[0];
  const declaration = definition?.node;

  if (constantDeclarator(declaration)) return testContext(scope, declaration.init, seen);

  if (definition?.type !== 'Parameter') return false;

  if (runnerContextAnnotation(scope.context, definition)) return true;

  const parent = declaration.parent;

  return parent?.type === 'CallExpression' && classification(scope, parent.callee);
}

/** A parameter annotated with a runner's own `TestContext` type. */
function runnerContextAnnotation(context: any, definition: any): boolean {
  const annotation = definition.name?.typeAnnotation?.typeAnnotation;

  if (annotation?.type !== 'TSTypeReference') return false;

  const specifier = definitionOf(context, annotation.typeName);

  return (
    /^(?:node:test|vitest|vite-plus\/test)$/.test(specifier?.parent?.source?.value ?? '') &&
    importName(specifier) === 'TestContext'
  );
}

function invalidTestImport(filename: string, source: string, part: any): boolean {
  const name = importName(part);

  if (
    source === '@study/testing/vitest' &&
    name === 'test' &&
    ownerPrivateTestImport(filename, source, part.local?.name)
  )
    return false;

  return (
    part.type !== 'ImportSpecifier' ||
    part.local.name !== name ||
    (source === '@study/testing' &&
      testFile(filename) &&
      !testApiOwnerPath(filename) &&
      name !== 'test')
  );
}

function rawImport(node: any): boolean {
  return node.specifiers.some(
    (specifier: any) =>
      specifier.importKind !== 'type' &&
      (specifier.type !== 'ImportSpecifier' || rawNames.has(importName(specifier)!))
  );
}

function runnerEdge({ report }: Scope, node: any): void {
  const safe =
    node.type === 'ImportDeclaration'
      ? !rawImport(node)
      : node.type === 'ExportNamedDeclaration' &&
        node.specifiers.every((part: any) => !rawNames.has(part.local.name));

  if (!safe) report(node);

  if (
    node.type === 'ImportDeclaration' &&
    node.specifiers.some((part: any) => part.importKind !== 'type')
  )
    report(node, 'facade');
}

/** Imports from `@study/testing` or its private `vitest` facet. */
function adapterEdge(scope: Scope, node: any, source: string): void {
  const { filename, report } = scope;

  if (node.type !== 'ImportDeclaration') {
    report(node, 'loadedRegistration');
    report(node, 'staticNamespace');
  } else {
    for (const part of node.specifiers)
      if (invalidTestImport(filename, source, part)) report(part, 'namedImport');

    const specifier = node.specifiers.find(
      (part: any) => part.type === 'ImportSpecifier' && importName(part) === 'test'
    );

    if (specifier && !adapterRegistration(filename, source, specifier))
      report(node, 'canonicalOwner');
  }

  if (source === '@study/testing/vitest' && !testApiOwnerPath(filename)) report(node, 'facade');
}

function checkEdge(scope: Scope, node: any, source: string): void {
  const { filename, report } = scope;

  if (scenarioModules.has(source)) {
    if (scenarioOwnerSource(filename) === undefined) report(node, 'scenarioImport');
  } else if (
    source.startsWith('.') &&
    resolve(dirname(filename), source) ===
      resolve(workspaceRoot(filename), 'packages/testing/src/index.ts')
  )
    report(node, 'relativeImport');
  else if (source === '@study/testing/playwright') {
    if (!browserTestOwnerPath(filename)) report(node, 'facade');
  } else if (runners.test(source)) runnerEdge(scope, node);
  else if (/^@study\/testing(?:\/vitest)?$/.test(source)) adapterEdge(scope, node, source);
}

function scenarioExtensionBase(context: any, node: any): boolean {
  if (memberName(node?.callee) !== 'extend') return false;

  const base = importedValue(context, node.callee.object);

  return (
    (base?.source === '@study/testing' || base?.source === '@study/testing/vitest') &&
    (base.name === 'test.unit.stable' || base.name === 'baseTest.unit.stable')
  );
}

/** Scenario owners name their own extensions; everyone else may not store a named one. */
function storedScenarioExtension({ context, filename }: Scope, node: any): boolean {
  const declaration = node.parent?.type === 'VariableDeclarator' ? node.parent : undefined;

  if (!declaration || !scenarioExtensionBase(context, node)) return false;

  const name = declaration.id.type === 'Identifier' ? declaration.id.name : undefined;
  const starter = name !== undefined && /^test[A-Z]/.test(name);

  if (ownedScenarioName(filename, name, starter)) return false;

  return declaration.parent?.parent?.type === 'ExportNamedDeclaration' || starter;
}

function ownedScenarioName(filename: string, name: string | undefined, starter: boolean): boolean {
  const scenarioOwner =
    scenarioOwnerSource(filename) !== undefined || databaseScenarioOwnerPath(filename);

  return scenarioOwner && (name === 'runner' || name === 'test' || starter);
}

function localScenarioExtension(context: any, node: any): boolean {
  if (node?.type !== 'Identifier') return false;

  const declaration = definitionOf(context, node);

  return constantDeclarator(declaration) && scenarioExtensionBase(context, declaration.init);
}

function forbiddenOptions(node: any): boolean {
  return (
    node?.type === 'ObjectExpression' &&
    node.properties.some(
      (part: any) => part.type === 'Property' && forbidden.has(part.key.name ?? part.key.value)
    )
  );
}

/** A bare runner global, or a `test` import that is not the canonical one. */
function rawRegistration(scope: Scope, owner: any): boolean {
  if (owner?.type !== 'Identifier') return false;

  if (rawNames.has(owner.name) && !binding(scope.context, owner)) return true;

  const definition = definitionOf(scope.context, owner);

  return (
    owner.name === 'test' &&
    definition?.type === 'ImportSpecifier' &&
    importName(definition) === 'test' &&
    !approved(scope, owner)
  );
}

/** Registrations must use the canonical environment-qualified `test` API. */
function checkRegistrationName(scope: Scope, node: any, owner: any): void {
  const { context, filename, report } = scope;
  const [rootName, member, method] = importedPath(context, node.callee);

  if (rootName !== 'test') return;

  if (member === 'stable') report(node, 'environment');

  if (hookMembers.has(member!)) report(node, 'hookEnvironment');

  if (environments.has(member!) && method === 'stable') {
    if (!approved(scope, owner)) report(node, 'canonicalName');

    if (nestedRegistration(node) && !testApiOwnerPath(filename)) report(node, 'hiddenWrapper');
  }
}

function checkCall(scope: Scope, node: any): void {
  const { context, filename, report } = scope;
  const owner = root(node.callee);

  checkRegistrationName(scope, node, owner);

  if (rawRegistration(scope, owner)) report(node);

  if (storedScenarioExtension(scope, node)) report(node, 'storedWrapper');

  if (!filename.includes('/packages/testing/') && localScenarioExtension(context, node.callee))
    report(node, 'calledWrapper');

  if (classification(scope, node.callee) && forbiddenOptions(node.arguments[1]))
    report(node, 'disabled');
}

function insideTypeReference(node: any): boolean {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (['TSTypeQuery', 'TSTypeReference'].includes(parent.type)) return true;

    if (['Program', 'BlockStatement', 'ExpressionStatement'].includes(parent.type)) return false;
  }

  return false;
}

/** The canonical `test` namespace may only be used through direct member access. */
function checkIdentifier(scope: Scope, node: any): void {
  if (node.parent?.type === 'VariableDeclarator' && node.parent.id === node) return;

  if (node.name !== 'test' || !approved(scope, node) || insideTypeReference(node)) return;

  if (indirectReference(scope.context, node)) scope.report(node, 'namespaceAlias');
}

function indirectReference(context: any, node: any): boolean {
  const referenced = (binding(context, node)?.references ?? []).some(
    (part: any) => part.identifier === node
  );
  const directMember = node.parent?.type === 'MemberExpression' && node.parent.object === node;

  return referenced && !directMember;
}

function immediateUse(node: any): boolean {
  const parent = node.parent;

  return (
    (parent?.type === 'CallExpression' && parent.callee === node) ||
    (parent?.type === 'MemberExpression' && parent.object === node)
  );
}

function dynamicImportSource(context: any, node: any): string | undefined {
  if (node?.type !== 'Identifier') return undefined;

  const declaration = definitionOf(context, node);
  const initializer = constantDeclarator(declaration) ? declaration.init : undefined;
  const expression = initializer?.type === 'AwaitExpression' ? initializer.argument : initializer;

  return expression?.type === 'ImportExpression' ? stringLiteral(expression.source) : undefined;
}

/** A runner global read through `globalThis`, `window` or `global`. */
function globalRunner(context: any, node: any, name: string | undefined): boolean {
  return (
    rawNames.has(name!) &&
    ['globalThis', 'window', 'global'].includes(node.object.name) &&
    !binding(context, node.object)?.defs.length
  );
}

function checkMember(scope: Scope, node: any): void {
  const { context, report } = scope;
  const name = memberName(node);

  const [rootName, member] = importedPath(context, node);

  if (rootName === 'test' && member === 'stable') report(node, 'environment');

  if (classification(scope, node) && !immediateUse(node)) report(node, 'modifierAlias');

  if (globalRunner(context, node, name)) report(node);

  checkMemberUse(scope, node, name);
}

function checkMemberUse(scope: Scope, node: any, name: string | undefined): void {
  const { context, report } = scope;

  if (name === 'test' && testContext(scope, node.object)) report(node, 'runtimeSubtest');

  if (forbidden.has(name!) && classification(scope, node.object)) report(node, 'disabled');

  const source = dynamicImportSource(context, root(node.object));

  if (name === 'stable' && source !== undefined && !scenarioModules.has(source))
    report(node, 'scenarioStarter');
}

function checkDestructure(scope: Scope, node: any): void {
  if (
    node.id.type !== 'ObjectPattern' ||
    !node.id.properties.some((part: any) => part.key?.name === 'test')
  )
    return;

  const initializer = node.init?.type === 'AwaitExpression' ? node.init.argument : node.init;

  if (initializer?.type === 'ImportExpression') scope.report(node, 'scenarioStarter');

  if (testContext(scope, node.init)) scope.report(node, 'runtimeExtraction');
}

export default defineRule({
  meta: { type: 'problem', messages },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (
      workspaceFile(filename, adapterFiles) ||
      /\/packages\/testing\/test\/(?:api|vitest)\.types\.ts$/.test(filename)
    )
      return {};

    const scope: Scope = {
      context,
      filename,
      report: (node, messageId = 'registration') => context.report({ node, messageId })
    };
    const edges = moduleEdges(context, (node, source, typeOnly) => {
      if (source && !typeOnly) checkEdge(scope, node, source);
    });

    return {
      ...edges,
      CallExpression(node: any) {
        edges.CallExpression(node);
        checkCall(scope, node);
      },
      Identifier: (node: any) => checkIdentifier(scope, node),
      MemberExpression: (node: any) => checkMember(scope, node),
      VariableDeclarator: (node: any) => checkDestructure(scope, node)
    };
  }
});
