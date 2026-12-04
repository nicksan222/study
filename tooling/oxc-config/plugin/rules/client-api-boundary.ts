/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Route every client call to the server through `apps/client/src/lib/api`.          │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Client modules outside lib/api importing the server package, the RPC client library,    │
 * │ the contract's client factory or a transport module other than lib/api. Client code    │
 * │ uses TanStack Query directly: no other query library and no local `useQuery` or         │
 * │ `useMutation` wrappers.                                                                  │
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

const transports = /^lib\/study-client\/[^/]+(?:\.[jt]sx?)?$/;

const queryLibraries = /^(?:@tanstack\/query-core|react-query|swr)(?:\/|$)/;

const wrappers = new Set(['useQuery', 'useMutation']);

const message = 'Reach the server only through #client/lib/api.';

const queryMessage =
  'Use useQuery and useMutation from @tanstack/react-query with #client/lib/api options; do not wrap them.';

/** The client file a local specifier names, or null for a package. */
function localTarget(path: string, source: string): string | null {
  if (source.startsWith('#client/')) return source.slice('#client/'.length);

  return source.startsWith('.') ? resolveRelative(path, source) : null;
}

function reachesServer(path: string, source: string): boolean {
  const target = localTarget(path, source);

  return (
    serverPackages.test(source) ||
    (target !== null && (target.startsWith('../../server') || transports.test(target)))
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/apps/client/src/');

    if (path === null) return {};

    const declared = (node: any) => {
      if (node?.type === 'Identifier' && wrappers.has(node.name))
        context.report({ node, message: queryMessage });
    };
    const definitions = {
      FunctionDeclaration(node: any) {
        declared(node.id);
      },
      VariableDeclarator(node: any) {
        declared(node.id);
      },
      ExportSpecifier(node: any) {
        if (node.parent.source?.value !== '@tanstack/react-query') declared(node.exported);
      }
    };

    if (path.startsWith('lib/api/')) return definitions;

    const sources = moduleSources((node, source) => {
      if (queryLibraries.test(source)) {
        context.report({ node, message: queryMessage });

        return;
      }

      if (reachesServer(path, source)) {
        context.report({ node, message });

        return;
      }

      if (source !== '@study/contracts' || node.type !== 'ImportDeclaration') return;

      for (const specifier of node.specifiers ?? [])
        if (specifier.imported?.name === 'createStudyClient')
          context.report({ node: specifier, message });
    });

    return { ...definitions, ...sources };
  }
});
