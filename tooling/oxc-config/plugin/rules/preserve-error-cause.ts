/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Retain the original cause when wrapping caught server failures.                    │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents Error and canonical StudyError wrappers from losing the caught failure. Checks  │
 * │ direct catch-body throws and messages referring to the caught binding; nested functions  │
 * │ and unrelated validation failures are outside that scope.                                │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   try { run(); } catch (cause) { throw new Error('failed', { cause }); }                 │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   try { run(); } catch (cause) { throw new Error('failed'); }                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { importedValue } from '../architecture-imports.ts';
import { binding } from '../lexical-bindings.ts';
import { property } from '../syntax.ts';
import { production } from './synchronous-transactions.ts';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    function wrapperKind(callee: any): boolean | null {
      const resolved = importedValue(context, callee);

      if (
        resolved?.name === 'StudyError' &&
        (resolved.source === '@study/server/api' || resolved.target === 'api/errors')
      )
        return true;

      if (
        callee.type === 'Identifier' &&
        callee.name === 'Error' &&
        !binding(context, callee)?.defs.length
      )
        return false;

      return null;
    }

    return {
      NewExpression(node) {
        const study = wrapperKind(node.callee);

        if (study === null) return;

        const caught = nearestCatch(node.parent);

        if (!namedCatch(caught)) return;

        const messageIndex = study ? 1 : 0;
        const message = node.arguments[messageIndex];

        if (!message) return;

        const caughtBinding = binding(context, caught.param);

        function refers(node: any): boolean {
          if (!node || typeof node !== 'object') return false;

          if (node.type === 'Identifier') return binding(context, node) === caughtBinding;

          for (const [key, value] of Object.entries(node)) {
            if (['parent', 'loc', 'range', 'key', 'property'].includes(key)) continue;

            if (Array.isArray(value) ? value.some(refers) : refers(value)) return true;
          }

          return false;
        }

        const directThrow = directCatchThrow(node, caught);

        if (!refers(message) && !directThrow) return;

        const options = node.arguments[messageIndex + 1];
        const cause = property(options, 'cause');

        if (cause?.type !== 'Identifier' || binding(context, cause) !== caughtBinding)
          context.report({
            node,
            message: 'Preserve the caught failure with an explicit cause when wrapping its message.'
          });
      }
    };
  }
});

function nearestCatch(caught: any): any {
  while (caught && caught.type !== 'CatchClause') {
    if (
      ['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'].includes(caught.type)
    )
      return null;

    caught = caught.parent;
  }

  return caught;
}

function directCatchThrow(node: any, caught: any): boolean {
  return node.parent?.type === 'ThrowStatement' && node.parent.parent === caught.body;
}

function namedCatch(caught: any): boolean {
  return !!caught?.param && caught.param.type === 'Identifier';
}
