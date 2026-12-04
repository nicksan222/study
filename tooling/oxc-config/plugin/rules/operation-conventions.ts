/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep feature stores composed from named row factories under one live-query scope.  │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents stores without a literal live-query scope, inline or anonymous row factories,   │
 * │ and row methods whose names are not lower camel case in server production stores.        │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { defineStore } from '#server/platform/definitions/define-store';               │
 * │   import { makeNoteRows } from './notes.ts';                                             │
 * │   export const NotesStore = defineStore('notes', makeNoteRows);                          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { defineStore } from '#server/platform/definitions/define-store';               │
 * │   export const NotesStore = defineStore(scope, ({ db }) => ({ note: () => db }));        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { propertyName } from '../effect-bindings.ts';
import { binding } from '../lexical-bindings.ts';
import { isFactory } from './module-factories.ts';
import { production, resourceType } from './synchronous-transactions.ts';

const factoryName = /^make[A-Z][a-zA-Z0-9]*$/;

const methodName = /^[a-z][a-zA-Z0-9]*$/;

function returnedObject(fn: any): any {
  if (fn.body?.type === 'ObjectExpression') return fn.body;

  if (fn.body?.type !== 'BlockStatement') return null;

  const statement = fn.body.body.find((part: any) => part.type === 'ReturnStatement');

  return statement?.argument?.type === 'ObjectExpression' ? statement.argument : null;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename) || !/\/features\/[^/]+\/store\//.test(context.filename))
      return {};

    const report = (node: any, message: string) => context.report({ node, message });

    function checkStore(node: any) {
      const [scope, ...factories] = node.arguments;

      if (
        scope?.type !== 'Literal' ||
        typeof scope.value !== 'string' ||
        !/^[a-z]/.test(scope.value)
      )
        report(node, 'defineStore takes the literal live-query scope its writes refresh first.');

      if (factories.length === 0) report(node, 'defineStore composes at least one make* factory.');

      for (const factory of factories) {
        const named =
          factory.type === 'Identifier' &&
          factoryName.test(factory.name) &&
          binding(context, factory)?.defs[0] !== undefined;

        if (!named) report(factory, 'Store rows come from named make* factories.');
      }
    }

    function rowFactory(node: any): boolean {
      const name: unknown = node.id?.name ?? node.parent?.id?.name;

      return (
        typeof name === 'string' &&
        factoryName.test(name) &&
        resourceType(context, node.params[0]?.typeAnnotation) === 'StoreResources'
      );
    }

    function checkFactory(node: any) {
      if (!rowFactory(node)) return;

      for (const item of returnedObject(node)?.properties ?? []) {
        if (item.type !== 'Property' || item.computed) continue;

        if (!methodName.test(propertyName(item.key) ?? ''))
          report(item, 'Store row methods must use lower camel case.');
      }
    }

    return {
      CallExpression(node: any) {
        if (isFactory(context, node.callee, 'store')) checkStore(node);
      },
      FunctionDeclaration: checkFactory,
      FunctionExpression: checkFactory,
      ArrowFunctionExpression: checkFactory
    };
  }
});
