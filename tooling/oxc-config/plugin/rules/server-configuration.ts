/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Read the environment only where server configuration is assembled.                 │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Server modules and tests other than `main.ts` and `core/config` importing @study/env.    │
 * │ Everything else receives typed options through dependency injection.                     │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // packages/server/src/core/config/study-options.ts                                    │
 * │   import { optionalEnvironment } from '@study/env';                                      │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // packages/server/src/notes/notes.service.ts                                          │
 * │   import { optionalEnvironment } from '@study/env';                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow } from '../application-layout.ts';

const message = 'Read environment variables in core/config or main.ts and inject typed options.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/');

    if (path === null || path === 'src/main.ts' || path.startsWith('src/core/config/')) return {};

    const report = (node: any) => {
      if (node.source?.value === '@study/env') context.report({ node, message });
    };

    return {
      ImportDeclaration: report,
      ExportNamedDeclaration: report,
      ExportAllDeclaration: report,
      ImportExpression: report
    };
  }
});
