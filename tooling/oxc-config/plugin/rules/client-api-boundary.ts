/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Route every client call to the server through `packages/client/src/lib/api`.           │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Client modules outside lib/api importing the server package, the RPC client library      │
 * │ or the contract's client factory. Client code                                            │
 * │ uses TanStack Query directly: no other query library and no local `useQuery` or          │
 * │ `useMutation` wrappers.                                                                  │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   import { orpc } from '#client/lib/api/index.ts';                                       │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   import { createORPCClient } from '@orpc/client';                                       │
 * │   import { createStudyClient } from '@study/server/api';                                 │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { pathBelow, resolveRelative } from '../application-layout.ts';
import { moduleEdges } from '../architecture-imports.ts';

const serverPackages = /^(?:@study\/server|@orpc\/[^/]+)(?:\/|$)/;

const publicApi = '@study/server/api';

const clientFactories = new Set(['createStudyClient', 'createStudyLink']);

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

  return serverPackages.test(source) || (target !== null && target.startsWith('../../server'));
}

function clientFactoryImport(specifier: any): boolean {
  if (specifier.type === 'ImportNamespaceSpecifier') return true;

  const name = specifier.imported ?? specifier.local;

  return clientFactories.has(name?.name ?? name?.value);
}

function publicApiEdge(context: any, node: any, typeOnly: boolean): void {
  if (typeOnly) return;

  if (node.type !== 'ImportDeclaration' && node.type !== 'ExportNamedDeclaration') {
    context.report({ node, message });

    return;
  }

  for (const specifier of node.specifiers.filter(clientFactoryImport))
    context.report({ node: specifier, message });
}

function testPolicyImport(path: string, source: string, node: any): boolean {
  return (
    path === 'test/setup.ts' &&
    source === '@study/server/testing/support' &&
    node.type === 'ImportDeclaration' &&
    node.specifiers.length === 1 &&
    node.specifiers[0].imported?.name === 'testPolicy'
  );
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const path = pathBelow(context.filename, '/packages/client/src/');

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

    const sources = moduleEdges(context, (node, source, typeOnly) => {
      if (source === null || testPolicyImport(path, source, node)) return;

      if (queryLibraries.test(source)) {
        context.report({ node, message: queryMessage });

        return;
      }

      if (source === publicApi) publicApiEdge(context, node, typeOnly);
      else if (reachesServer(path, source)) context.report({ node, message });
    });

    return { ...definitions, ...sources };
  }
});
