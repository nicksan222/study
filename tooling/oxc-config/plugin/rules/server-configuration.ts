/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Read process environment only where server configuration is assembled.             │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ `process.env` and `Bun.env` reads in server modules and tests other than `main.ts` and   │
 * │ `core/config`. Everything else receives typed options through dependency injection.      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/core/config/study-options.ts                                        │
 * │   const port = Bun.env.STUDY_PORT;                                                       │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/notes/notes.service.ts                                              │
 * │   const port = process.env.STUDY_PORT;                                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow } from '../application-layout.ts';
import { stringLiteral } from '../lexical-bindings.ts';
import { declarations, propertyName } from '../syntax.ts';
import { nativeGlobal } from './native-global.ts';

const message = 'Read environment variables in core/config or main.ts and inject typed options.';

function environmentProperty(key: any, computed: boolean): boolean {
  return (computed ? stringLiteral(key) : propertyName(key)) === 'env';
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/');

    if (path === null || path === 'src/main.ts' || path.startsWith('src/core/config/')) return {};

    const bindings = declarations(context);
    const environmentObject = (node: any) => {
      const owner = nativeGlobal(bindings, node);

      return owner === 'process' || owner === 'Bun';
    };

    return {
      MemberExpression(node: any) {
        if (environmentProperty(node.property, node.computed) && environmentObject(node.object))
          context.report({ node, message });
      },
      VariableDeclarator(node: any) {
        if (
          node.id?.type === 'ObjectPattern' &&
          node.id.properties.some((property: any) =>
            environmentProperty(property.key, property.computed)
          ) &&
          environmentObject(node.init)
        )
          context.report({ node, message });
      }
    };
  }
});
