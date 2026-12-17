/** Keeps the public server API and feature contracts browser-compatible. */
import { defineRule } from 'vite-plus/lint/plugins';

import {
  pathBelow,
  publicServerApi,
  resolveRelative,
  serverImportTarget
} from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';

const packages =
  /^(?:@study\/theme|@orpc\/contract|@orpc\/client(?:\/(?:fetch|message-port|standard))?|zod)$/;

const testPackages = new Set(['fast-check', 'vite-plus/test']);

const message = 'Public API files import only other public API files and browser-safe packages.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/server/src/');

    if (path === null || !publicServerApi(path.replace(/\.spec\.ts$/, '.ts'))) return {};

    return moduleEdges(context, (node, source) => {
      if (source !== null) {
        const target = source.startsWith('#') ? serverImportTarget(context.filename, source) : null;
        const allowed = source.startsWith('.')
          ? publicServerApi(resolveRelative(path, source))
          : (target !== null && publicServerApi(target)) ||
            packages.test(source) ||
            (path.endsWith('.spec.ts') && testPackages.has(source));

        if (allowed) return;
      }

      context.report({ node, message });
    });
  }
});
