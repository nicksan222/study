/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keeps browser journeys on the public harness with observable readiness evidence.   │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ packages/client/test/e2e code outside harness/ owning browser/server resources, mocking      │
 * │ requests, using fixed waits, DOM handles/coordinate shortcuts or forced locator actions. │
 * │ Specs use test, behavior names and awaited named screenshots.             │
 * │ ready callback returns or awaits an expect matcher. Alias tracking is intentionally      │
 * │ static.                                                                                  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │ // packages/client/test/e2e/example.test.ts                                                  │
 * │ import { test } from './harness/index.ts';                                                   │
 * │ test('Notes', async ({ page, expectScreenshot, expect }) => {             │
 * │ await expectScreenshot('ready', {                                                        │
 * │ ready: () => expect(page.getByRole('heading')).toBeVisible() });                         │
 * │ });                                                                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │ // packages/client/test/e2e/example.test.ts                                                  │
 * │ await page.getByRole('button').click({ force: true });                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { importedValue, moduleEdges } from '../architecture-imports.ts';
import {
  binding,
  constantAliasValue,
  destructuredBinding,
  enterNode,
  memberName
} from '../lexical-bindings.ts';
import { resolveValue } from '../module-values.ts';
import { walk } from '../syntax.ts';
import { browserHarnessEntry } from '../test-owners.ts';

function fields(node: any): any[] {
  return node?.type === 'ObjectExpression' ? node.properties : [];
}

function callback(node: any): any {
  return node.arguments.find((argument: any) =>
    ['ArrowFunctionExpression', 'FunctionExpression'].includes(argument.type)
  );
}

function expectCall(node: any): boolean {
  if (node?.type !== 'CallExpression') return false;

  return node.callee?.name === 'expect';
}

function explicitReadiness(node: any): boolean {
  const ready = fields(node).find((part: any) => part.key?.name === 'ready')?.value;

  if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(ready?.type)) return false;

  function assertion(node: any): boolean {
    if (node?.type !== 'CallExpression' || node.callee?.type !== 'MemberExpression') return false;

    return expectCall(node.callee.object);
  }

  if (ready.body.type !== 'BlockStatement')
    return assertion(ready.body.type === 'AwaitExpression' ? ready.body.argument : ready.body);

  let waited = false;

  walk(ready.body, (node: any) => {
    let owner = node.parent;

    while (
      owner &&
      !['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(owner.type)
    )
      owner = owner.parent;

    if (owner !== ready) return;

    if (
      (node.type === 'AwaitExpression' || node.type === 'ReturnStatement') &&
      assertion(node.argument)
    )
      waited = true;
  });

  return waited;
}

function awaitsScreenshot(node: any, local: string): boolean {
  if (node.type !== 'AwaitExpression') return false;

  const call = node.argument;

  if (call?.type !== 'CallExpression' || call.callee?.name !== local) return false;

  const name = call.arguments[0];

  return (
    name?.type === 'Literal' &&
    typeof name.value === 'string' &&
    explicitReadiness(call.arguments[1])
  );
}

function hasScreenshot(call: any): boolean {
  const body = callback(call);
  const parts = body?.params?.[0]?.properties ?? [];
  const part = parts.find((property: any) => property.key?.name === 'expectScreenshot');
  const local = part?.value?.name;

  if (!local) return false;

  let captured = false;

  walk(body.body, (node) => {
    if (awaitsScreenshot(node, local)) captured = true;
  });

  return captured;
}

const selectorActions = new Set([
  'click',
  'dblclick',
  'fill',
  'type',
  'check',
  'uncheck',
  'setChecked',
  'press',
  'hover',
  'focus',
  'tap',
  'selectOption',
  'setInputFiles',
  'dispatchEvent',
  'dragAndDrop',
  'waitForSelector'
]);

const domAccess = new Set([
  'dispatchEvent',
  'evaluate',
  'evaluateAll',
  'evaluateHandle',
  '$',
  '$$',
  '$eval',
  '$$eval',
  'elementHandle',
  'elementHandles'
]);

function callResult(method: string | null): string | null {
  if (
    /^(?:page|locator)\.(?:locator|frameLocator|getBy\w+|filter|first|last|nth|and|or|contentFrame|owner)$/.test(
      method ?? ''
    )
  )
    return 'locator';

  if (/^page\.(?:frame|mainFrame)$/.test(method ?? '')) return 'page';

  return method === 'page.frames' ? 'frames' : null;
}

function parameterPage(definition: any, name: string): boolean {
  if (definition?.type !== 'Parameter') return false;

  const part = definition.name?.parent;
  const key = part?.key?.name ?? part?.key?.value;

  return (part?.type === 'Property' && key === 'page') || ['page', 'frame'].includes(name);
}

function browserType(node: any): string | null {
  const name = node?.typeAnnotation?.typeAnnotation?.typeName?.name;
  const types: Record<string, string> = {
    Page: 'page',
    Frame: 'page',
    Locator: 'locator',
    FrameLocator: 'locator',
    ElementHandle: 'handle'
  };

  return types[name] ?? null;
}

// Undefined means absent; null means an unresolved property could override force.
function forceOption(context: any, node: any, seen = new Set<any>()): any {
  const value = resolveValue(context, node);

  if (!enterNode(value, seen) || value.type !== 'ObjectExpression') return null;

  for (const part of [...value.properties].reverse()) {
    if (part.type === 'SpreadElement') {
      const force = forceOption(context, part.argument, new Set(seen));

      if (force === undefined) continue;

      return force;
    }

    if (part.computed && part.key.type !== 'Literal') return null;

    if ((part.key.name ?? part.key.value) === 'force') return resolveValue(context, part.value);
  }

  return undefined;
}

function forceEnabled(context: any, options: any): boolean {
  const force = forceOption(context, options);

  return force !== undefined && !(force?.type === 'Literal' && force.value === false);
}

function browserBindings(context: any) {
  // shortcut: follow static constant aliases and known browser factories, not arbitrary data flow.
  function resolve(node: any, seen = new Set<any>()): string | null {
    if (!enterNode(node, seen)) return null;

    if (['AwaitExpression', 'TSAsExpression', 'TSNonNullExpression'].includes(node.type))
      return resolve(node.argument ?? node.expression, seen);

    if (node.type === 'CallExpression') return callResult(resolve(node.callee, seen));

    if (node.type === 'MemberExpression') {
      const base = resolve(node.object, seen);
      const name = memberName(node);

      if (base === 'frames') return 'page';

      return base && name ? `${base}.${name}` : null;
    }

    if (node.type !== 'Identifier') return null;

    return resolveIdentifier(node, seen);
  }

  function resolveIdentifier(node: any, seen: Set<any>): string | null {
    const definition = binding(context, node)?.defs[0];
    const declaration = definition?.node;
    const type = browserType(definition?.name);

    if (type) return type;

    if (!declaration && ['page', 'frame'].includes(node.name)) return 'page';

    if (parameterPage(definition, node.name)) return 'page';

    return resolveAlias(node, declaration, seen);
  }

  function resolveAlias(node: any, declaration: any, seen: Set<any>): string | null {
    return constantAliasValue(declaration, seen, resolve, (pattern, base) => {
      const part = destructuredBinding(pattern, node.name);
      const key = part?.key?.name ?? part?.key?.value;

      return base && key ? `${base}.${key}` : null;
    });
  }

  function forbidden(base: string | null, name: string | undefined): boolean {
    return Boolean(
      base &&
      name &&
      (base === 'handle' ||
        (['page', 'locator'].includes(base) && domAccess.has(name)) ||
        (base === 'page' &&
          (selectorActions.has(name) || ['mouse', 'request', 'context'].includes(name))))
    );
  }

  function forced(node: any): boolean {
    const action = resolve(node.callee)?.match(/^(page|locator)\.([^.]+)$/);
    const method = action?.[2];

    if (
      !method ||
      !(selectorActions.has(method) || ['dragTo', 'clear', 'selectText'].includes(method))
    )
      return false;

    const positions: Record<string, number> = {
      fill: 1,
      type: 1,
      press: 1,
      setChecked: 1,
      selectOption: 1,
      setInputFiles: 1,
      dragTo: 1,
      dragAndDrop: 1,
      dispatchEvent: 2
    };
    const index = (positions[method] ?? 0) + (action?.[1] === 'page' ? 1 : 0);
    const options = node.arguments[index];

    return options ? forceEnabled(context, options) : false;
  }

  return { resolve, forbidden, forced };
}

function destructuringKey(node: any): boolean {
  return (
    node.parent?.type === 'Property' &&
    node.parent.key === node &&
    !node.parent.computed &&
    node.parent.parent?.type === 'ObjectPattern'
  );
}

function descriptiveTitle(node: any): boolean {
  return (
    node?.type === 'Literal' &&
    typeof node.value === 'string' &&
    node.value.trim().split(/\s+/).length >= 2 &&
    !/\bW\d{3}\b/i.test(node.value)
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const filename = context.filename.replaceAll('\\', '/');

    if (
      !/\/packages\/client\/test\/e2e\//.test(filename) ||
      filename.includes('/packages/client/test/e2e/harness/')
    )
      return {};

    const browser = browserBindings(context);
    const locatorMessage =
      'Use Playwright Locators for browser interactions; DOM handles, selector actions and mouse coordinates are forbidden.';
    const spec = /\.(?:test|spec)\.[jt]sx?$/.test(filename);
    const blocked = new Set([
      'route',
      'routeFromHAR',
      'routeWebSocket',
      'waitForTimeout',
      'sleep',
      'fetch'
    ]);
    const edges = moduleEdges(context, (node, source, typeOnly) => {
      if (!source || typeOnly) return;

      if (browserHarnessEntry(filename, source)) {
        if (
          node.type !== 'ImportDeclaration' ||
          node.specifiers.some(
            (part: any) =>
              part.type !== 'ImportSpecifier' ||
              part.imported?.name !== 'test' ||
              part.local?.name !== 'test'
          )
        )
          context.report({
            node,
            message: 'Import only the named test fixture directly from the journey harness.'
          });

        return;
      }

      if (/harness\//.test(source)) {
        context.report({ node, message: 'Journeys use only the public test API and fixtures.' });

        return;
      }

      if (
        source !== '@study/server/api' &&
        /^(?:playwright(?:-core)?(?:\/|$)|@playwright\/|@study\/server(?:\/|$)|vite(?:-plus)?$|node:(?:http|net|child_process|timers(?:\/promises)?))/.test(
          source
        )
      )
        context.report({
          node,
          message: 'Browser specs must acquire resources through the shared E2E harness.'
        });
    });

    let journeys = 0;

    function registration(node: any): boolean {
      const test = importedValue(context, node.callee);

      return Boolean(
        test &&
        browserHarnessEntry(filename, test.source) &&
        /^test(?:\.(?:only|skip|fixme|fail))?$/.test(test.name)
      );
    }

    function directRegistration(node: any): boolean {
      const callee = node.callee;
      const declaration = binding(context, callee)?.defs[0]?.node;

      return (
        callee.type === 'Identifier' &&
        callee.name === 'test' &&
        declaration?.type === 'ImportSpecifier' &&
        declaration.imported?.name === 'test' &&
        browserHarnessEntry(filename, declaration.parent?.source?.value ?? '')
      );
    }

    return {
      ...edges,
      Program(node: any) {
        const name = filename.split('/').at(-1) ?? '';

        if (spec && /^(?:w\d+|workflow[-_]\d+)(?:[-_.]|$)/i.test(name))
          context.report({
            node,
            message:
              'Name journey files after behavior, like plain-note.test.ts; workflow IDs belong in the local tracker.'
          });
      },
      'Program:exit'(node: any) {
        if (spec && journeys === 0)
          context.report({
            node,
            message: 'Declare a browser journey directly with the Playwright test fixture.'
          });
      },
      MemberExpression(node: any) {
        if (browser.forbidden(browser.resolve(node.object), memberName(node)))
          context.report({ node, message: locatorMessage });

        if (
          blocked.has(memberName(node) ?? '') ||
          (memberName(node) === 'setTimeout' &&
            ['globalThis', 'window', 'global'].includes(node.object?.name) &&
            !binding(context, node.object)?.defs.length)
        )
          context.report({
            node,
            message: 'Browser specs cannot mock requests or use fixed waits.'
          });
      },
      Identifier(node: any) {
        if (
          ['setTimeout', 'fetch', 'XMLHttpRequest', 'WebSocket'].includes(node.name) &&
          node.parent?.type !== 'ImportSpecifier' &&
          !binding(context, node)?.defs.length &&
          !destructuringKey(node) &&
          !(
            node.parent?.type === 'MemberExpression' &&
            node.parent.property === node &&
            !node.parent.computed
          )
        )
          context.report({ node, message: 'Browser specs cannot use fixed waits.' });
      },
      ObjectPattern(node: any) {
        const parameter = node.parent?.type === 'AssignmentPattern' ? node.parent : node;

        if (!parameter.parent?.params?.includes(parameter)) return;

        for (const part of node.properties)
          if (browser.forbidden(browserType(node), part.key?.name ?? part.key?.value))
            context.report({ node: part, message: locatorMessage });
      },
      VariableDeclarator(node: any) {
        if (node.id.type === 'ObjectPattern')
          for (const part of node.id.properties)
            if (browser.forbidden(browser.resolve(node.init), part.key?.name ?? part.key?.value))
              context.report({ node: part, message: locatorMessage });

        if (
          node.id.type === 'ObjectPattern' &&
          node.id.properties.some((part: any) => blocked.has(part.key?.name ?? part.key?.value))
        )
          context.report({
            node,
            message: 'Browser specs cannot mock requests or use fixed waits.'
          });
      },
      CallExpression(node: any) {
        edges.CallExpression(node);

        if (browser.forced(node))
          context.report({
            node,
            message: 'Use locator actionability checks instead of force: true.'
          });

        if (!spec || !registration(node)) return;

        journeys++;

        if (!directRegistration(node)) {
          context.report({
            node,
            message: 'Declare every browser journey directly with test from the journey harness.'
          });

          return;
        }

        if (!hasScreenshot(node))
          context.report({
            node,
            message: 'Every E2E must await a named screenshot with explicit readiness.'
          });

        if (!descriptiveTitle(node.arguments[0]))
          context.report({
            node,
            message: 'Give each E2E a clear behavior title without a workflow ID.'
          });
      }
    };
  }
});
