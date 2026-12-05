/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Replace imports climbing multiple parent levels with aliases.                      │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Prevents module edges from depending on distant directory structure. Counts normalized   │
 * │ parent traversal across imports, exports and recognized loaders. The application server  │
 * │ and contract package import relatively so decorator metadata and feature folders stay    │
 * │ explicit; their own layout rules govern those edges.                                     │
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

const relativeLayouts = ['/apps/server/', '/packages/contracts/src/'];

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = context.filename.replaceAll('\\', '/');

    if (relativeLayouts.some((root) => path.includes(root))) return {};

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
