/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Read process environment only where server configuration is assembled.             │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ `process.env` and `Bun.env` reads in server modules and tests other than `main.ts` and   │
 * │ `core/config`. Everything else receives typed options through dependency injection.      │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/core/config/study-options.ts                                        │
 * │   const port = Bun.env.STUDY_PORT;                                                       │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/notes/notes.service.ts                                              │
 * │   const port = process.env.STUDY_PORT;                                                   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow } from '../application-layout.ts';
import { propertyName } from '../syntax.ts';

const environmentOwners = new Set(['process', 'Bun']);

const message = 'Read environment variables in core/config or main.ts and inject typed options.';

function environmentObject(node: any): boolean {
  return node?.type === 'Identifier' && environmentOwners.has(node.name);
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/server/');

    if (path === null || path === 'src/main.ts' || path.startsWith('src/core/config/')) return {};

    return {
      MemberExpression(node: any) {
        if (environmentObject(node.object) && propertyName(node.property) === 'env')
          context.report({ node, message });
      },
      VariableDeclarator(node: any) {
        if (
          environmentObject(node.init) &&
          node.id?.type === 'ObjectPattern' &&
          node.id.properties.some((property: any) => propertyName(property.key) === 'env')
        )
          context.report({ node, message });
      }
    };
  }
});
