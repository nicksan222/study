/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep packages outside the chosen stack out of every workspace.                     │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Imports of the functional runtime package family and of decorator-based validation and   │
 * │ transformation packages. Server validation uses Zod schemas from `@study/contracts`.     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { projectSchema } from '@study/contracts';                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { IsString } from 'class-validator';                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';

const runtimePackages = /^(?:effect|@effect\/[^/]+)(?:\/|$)/;

const decoratorValidation = /^class-(?:validator|transformer)(?:\/|$)/;

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    return moduleEdges(context, (node, source) => {
      if (source === null) return;

      if (runtimePackages.test(source))
        context.report({
          node,
          message: 'Use NestJS providers, promises and Bun APIs; do not import this package.'
        });
      else if (decoratorValidation.test(source))
        context.report({
          node,
          message: 'Validate with Zod schemas from @study/contracts; do not import this package.'
        });
    });
  }
});
