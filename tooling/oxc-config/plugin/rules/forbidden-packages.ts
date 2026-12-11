/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep packages outside the chosen stack out of every workspace.                     │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Imports of the functional runtime package family and of decorator-based validation and   │
 * │ transformation packages. Server validation uses Zod schemas from `@study/server/api`.     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { projectSchema } from '@study/server/api';                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { IsString } from 'class-validator';                                            │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';
import {
  excludesDecoratorValidation,
  excludesRuntimePackage
} from '../forbidden-package-policy.ts';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    return moduleEdges(context, (node, source) => {
      if (source === null) return;

      if (
        source === '@study/server/theme-css' &&
        !context.filename
          .replaceAll('\\', '/')
          .endsWith('/tooling/scripts/development/generate-theme-css.ts')
      ) {
        context.report({
          node,
          message: 'Only the theme CSS generator imports the database theme reader.'
        });

        return;
      }

      if (
        source === '@study/server/testing/seed' &&
        !context.filename.replaceAll('\\', '/').includes('/tooling/scripts/seed/')
      )
        context.report({
          node,
          message: 'Only database seed scripts import the server seed fixture.'
        });
      else if (excludesRuntimePackage(source))
        context.report({
          node,
          message: 'Use NestJS providers, promises and Bun APIs; do not import this package.'
        });
      else if (excludesDecoratorValidation(source))
        context.report({
          node,
          message: 'Validate with Zod schemas from @study/server/api; do not import this package.'
        });
    });
  }
});
