/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Replace imports climbing multiple parent levels with aliases.                      │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents module edges from depending on distant directory structure. Counts normalized   │
 * │ parent traversal across imports, exports and recognized loaders. The application server  │
 * │ uses explicit feature edges and Core aliases governed by its own server layout rules.   │
 * │                                                                                          │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import './reads.ts';                                                                   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import '../../core/database/database.service.ts';                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleEdges } from '../architecture-imports.ts';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');

    if (path.includes('/packages/server/')) return {};

    return moduleEdges(context, (node, source) => {
      if (source === null || !source.startsWith('.')) return;

      const normalized = source.replaceAll('\\', '/');
      let depth = 0;
      let descendants = 0;

      for (const part of normalized.split('/')) {
        if (part === '..') {
          if (descendants > 0) descendants--;
          else depth++;
        } else if (part && part !== '.') descendants++;
      }

      if (depth >= 2)
        context.report({
          node,
          message: 'Define a package import alias instead of traversing two or more parent levels.'
        });
    });
  }
});
