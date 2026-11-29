/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Require canonical identities on exported feature service tags.                     │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ In production feature services, checks exported defineService identity and arity.        │
 * │ A feature index may reexport named operations from its service folder.                   │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/features/notes/service/index.ts                                     │
 * │   import { defineService } from '#server/platform/definitions/define-service';           │
 * │   export const Notes = defineService('study/Notes', make);                               │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/features/notes/service/index.ts                                     │
 * │   import { defineService } from '#server/platform/definitions/define-service';           │
 * │   export const Notes = defineService('study/Wrong', make);                               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { ownedServiceReexport, serverPath, targetPath } from '../architecture-imports.ts';
import { entry, factoryCall } from './module-factories.ts';
import { production } from './synchronous-transactions.ts';

function reexportsRuntimeService(context: any, node: any, domain: string): boolean {
  return (
    node.specifiers.some((specifier: any) => specifier.exportKind !== 'type') &&
    ownedServiceReexport(node, targetPath(context.filename, node.source.value), domain)
  );
}

function checkTag(context: any, call: any, expected: string) {
  const key = call.arguments[0];

  if (key?.type !== 'Literal' || key.value !== expected)
    context.report({ node: call, message: `Use the feature-owned service identity ${expected}.` });

  if (call.arguments.length !== 2 || call.arguments[1]?.type === 'SpreadElement')
    context.report({ node: call, message: 'Pass only identity and factory to defineService.' });
}

/** Feature-owned service identities are explicit and unique. */
export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    const info = entry(context.filename);
    const serviceEntry = info?.owner === 'service' ? info : undefined;
    const path = serverPath(context.filename);
    const domain = serviceEntry?.domain ?? /^features\/([^/]+)\/service\//.exec(path ?? '')?.[1];

    if (!domain) return {};

    const expected = `study/${domain.replace(/(^|-)([a-z])/g, (_, _separator, letter) => letter.toUpperCase())}`;
    const calls = new Set<any>();
    let reexport = false;

    function collect(value: any) {
      const call = factoryCall(context, value, 'service');

      if (call) calls.add(call);
    }

    function collectNamed(node: any) {
      if (node.declaration?.type === 'VariableDeclaration')
        for (const declaration of node.declaration.declarations) collect(declaration.init);

      for (const specifier of node.specifiers)
        if (specifier.exportKind !== 'type') collect(specifier.local);
    }

    return {
      ExportNamedDeclaration(node: any) {
        if (node.exportKind === 'type') return;

        if (node.source) {
          if (serviceEntry?.index) reexport ||= reexportsRuntimeService(context, node, domain);

          return;
        }

        collectNamed(node);
      },
      ExportDefaultDeclaration(node: any) {
        collect(node.declaration);
      },
      'Program:exit'(node: any) {
        if (calls.size > 1 || (serviceEntry && calls.size === 0 && !reexport)) {
          context.report({
            node,
            message: 'Declare one exported feature capability using defineService.'
          });
        }

        for (const call of calls) checkTag(context, call, expected);
      }
    };
  }
});
