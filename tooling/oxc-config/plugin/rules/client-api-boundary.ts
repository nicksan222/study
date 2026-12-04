/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Route every client call to the server through `apps/client/src/lib/api`.          │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Client modules outside lib/api importing the server package, the RPC client library,    │
 * │ the contract's client factory or a transport module other than lib/api.                  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { rpc } from '#client/lib/api/rpc.ts';                                          │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { createORPCClient } from '@orpc/client';                                       │
 * │   import { createStudyClient } from '@study/contracts';                                  │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { moduleSources, pathBelow, resolveRelative } from '../application-layout.ts';

const serverPackages = /^(?:@study\/server|@orpc\/[^/]+)(?:\/|$)/;

const transports = /^lib\/(?:effect\/(?:rpc|native)|study-client\/[^/]+)(?:\.[jt]sx?)?$/;

const message = 'Reach the server only through #client/lib/api.';

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/client/src/');

    if (path === null || path.startsWith('lib/api/')) return {};

    return moduleSources((node, source) => {
      const target = source.startsWith('#client/')
        ? source.slice('#client/'.length)
        : source.startsWith('.')
          ? resolveRelative(path, source)
          : null;

      if (
        serverPackages.test(source) ||
        (target !== null && (target.startsWith('../../server') || transports.test(target)))
      ) {
        context.report({ node, message });

        return;
      }

      if (source !== '@study/contracts' || node.type !== 'ImportDeclaration') return;

      for (const specifier of node.specifiers ?? [])
        if (specifier.imported?.name === 'createStudyClient')
          context.report({ node: specifier, message });
    });
  }
});
