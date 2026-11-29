/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep public feature entry exports on canonical construction boundaries.            │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ In production server feature service/store entries and RPC/workflow owners, prevents     │
 * │ public helpers and objects bypassing definition factories. Allows service layers,        │
 * │ canonical service reexports from feature indexes and execution functions registered with │
 * │ defineWorkflowHandler; store entries must export a factory result.                       │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   // apps/server/src/features/notes/service/index.ts                                     │
 * │   import { defineService } from '#server/platform/definitions/define-service';           │
 * │   export const Notes = defineService('study/Notes', make);                               │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   // apps/server/src/features/notes/service/index.ts                                     │
 * │   export const Notes = {};                                                               │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import {
  canonicalImport,
  featureRole,
  ownedServiceReexport,
  targetPath
} from '../architecture-imports.ts';
import { effectBindings } from '../effect-bindings.ts';
import {
  binding,
  memberName as property,
  constantDeclarator,
  enterNode
} from '../lexical-bindings.ts';
import { property as field, walk } from './effect-lifecycle-syntax.ts';
import { production } from './synchronous-transactions.ts';

type FactoryOwner = 'service' | 'store' | 'rpc' | 'workflow' | 'workflow-handler';

function roleEntry(path: string): ReturnType<typeof entry> {
  const role = featureRole(path);

  if (!/\/apps\/server\/src\/features\//.test(path)) return null;

  if (role !== 'rpc' && role !== 'workflow') return null;

  if (role === 'workflow' && /\/workflows\/internal\//.test(path)) return null;

  return {
    domain: /features\/([^/]+)/.exec(path)![1],
    owner: role,
    index: path.endsWith('/workflows/index.ts')
  };
}

export function entry(
  filename: string
): { domain: string; owner: FactoryOwner; index: boolean } | null {
  const path = filename.replaceAll('\\', '/');

  if (!production(path)) return null;

  const role = roleEntry(path);

  if (role) return role;

  const match =
    /\/apps\/server\/src\/features\/([^/]+)\/(index\.ts|(?:service|store)\/index\.ts)$/.exec(path);

  if (!match) {
    const legacy =
      /\/apps\/server\/src\/features\/([^/]+)\/((?:[^/]+\/)*(?:[^/]+\.)?(service|store)\.ts)$/.exec(
        path
      );

    return legacy
      ? { domain: legacy[1], owner: legacy[3] as 'service' | 'store', index: false }
      : null;
  }

  return {
    domain: match[1],
    owner: match[2] === 'store/index.ts' ? 'store' : 'service',
    index: match[2] === 'index.ts'
  };
}

export function resolveValue(context: any, node: any, seen = new Set<any>()): any {
  if (!enterNode(node, seen)) return null;

  if (
    [
      'TSAsExpression',
      'TSSatisfiesExpression',
      'TSNonNullExpression',
      'ParenthesizedExpression'
    ].includes(node.type)
  )
    return resolveValue(context, node.expression, seen);

  if (node.type === 'Identifier') {
    const def = binding(context, node)?.defs[0]?.node;

    if (def?.type === 'FunctionDeclaration') return def;

    if (constantDeclarator(def)) return resolveValue(context, def.init, seen);
  }

  return node;
}

export function isFactory(context: any, node: any, owner: FactoryOwner): boolean {
  const expected =
    owner === 'workflow-handler'
      ? 'defineWorkflowHandler'
      : `define${owner[0].toUpperCase()}${owner.slice(1)}`;

  return canonicalImport(context, node, `define-${owner}`, expected);
}

export function factoryCall(context: any, node: any, owner: FactoryOwner): any {
  const value = resolveValue(context, node);

  return value?.type === 'CallExpression' && isFactory(context, value.callee, owner) ? value : null;
}

function entryReexport(context: any, node: any, domain: string): boolean {
  const target = targetPath(context.filename, node.source?.value);

  return (
    target === `features/${domain}/service/index` ||
    target === `features/${domain}/${domain}.service` ||
    target === `features/${domain}/service`
  );
}

/** Workflow indexes expose named execution boundaries from sibling owners only. */
function workflowReexport(context: any, node: any, domain: string): boolean {
  const target = targetPath(context.filename, node.source.value);
  const prefix = `features/${domain}/workflows/`;

  return (
    !!target?.startsWith(prefix) &&
    !target.slice(prefix.length).includes('/') &&
    target !== `${prefix}index` &&
    node.specifiers.every(
      (specifier: any) =>
        specifier.exportKind === 'type' ||
        /(?:Workflow|Handler|Registration)$/.test(specifier.local.name)
    )
  );
}

/** Keep public domain entry exports on the canonical construction boundary. */
export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    const info = entry(context.filename);

    if (!info) return {};

    const effects = effectBindings(context);
    const { owner, domain, index } = info;
    const expected =
      owner === 'workflow'
        ? 'defineWorkflowHandler'
        : `define${owner[0].toUpperCase()}${owner.slice(1)}`;
    let runtimeExport = false;
    const executions = new Set<any>();

    function check(node: any, value: any) {
      runtimeExport = true;

      if (factoryCall(context, value, owner)) return;

      if (owner === 'workflow' && factoryCall(context, value, 'workflow-handler')) return;

      const resolved = resolveValue(context, value);

      if (workflowExecution(resolved)) return;

      if (
        owner === 'service' &&
        property(resolved) === 'layer' &&
        factoryCall(context, resolved.object, 'service')
      )
        return;

      context.report({ node, message: `Exported feature ${owner} modules must use ${expected}.` });
    }

    function workflowExecution(resolved: any): boolean {
      return (
        owner === 'workflow' &&
        executions.has(resolved) &&
        (['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(
          resolved?.type
        ) ||
          (resolved?.type === 'CallExpression' &&
            effects.resolve(resolved.callee) === 'Effect.fnUntraced'))
      );
    }

    function checkReexport(node: any) {
      if (
        node.specifiers.length > 0 &&
        node.specifiers.every((specifier: any) => specifier.exportKind === 'type')
      )
        return;

      if (node.specifiers.some((specifier: any) => specifier.exportKind !== 'type'))
        runtimeExport = true;

      if (!allowsReexport(node))
        context.report({
          node,
          message: `Feature ${owner} exports must be defined by ${expected}.`
        });
    }

    function allowsReexport(node: any): boolean {
      if (index && owner === 'workflow')
        return entryReexport(context, node, domain) || workflowReexport(context, node, domain);

      if (!index || owner !== 'service') return false;

      return ownedServiceReexport(node, targetPath(context.filename, node.source.value), domain);
    }

    return {
      ImportDeclaration: effects.imports,
      Program(node: any) {
        if (owner !== 'workflow') return;

        walk(node, (part: any) => {
          if (
            part.type !== 'CallExpression' ||
            !isFactory(context, part.callee, 'workflow-handler')
          )
            return;

          const options = resolveValue(context, part.arguments[1]);

          executions.add(resolveValue(context, field(options, 'execute')));
        });
      },
      ExportNamedDeclaration(node: any) {
        if (node.exportKind === 'type') return;

        if (node.source) {
          checkReexport(node);

          return;
        }

        if (node.declaration?.type === 'VariableDeclaration')
          for (const item of node.declaration.declarations) check(item, item.init);
        else if (['ClassDeclaration', 'FunctionDeclaration'].includes(node.declaration?.type))
          check(node.declaration, node.declaration);

        for (const specifier of node.specifiers)
          if (specifier.exportKind !== 'type') check(specifier, specifier.local);
      },
      ExportAllDeclaration(node: any) {
        if (node.exportKind !== 'type') runtimeExport = true;

        if (
          node.exportKind !== 'type' &&
          (owner === 'service' || !index || !entryReexport(context, node, domain))
        )
          context.report({
            node,
            message: `Feature ${owner} exports must be defined by ${expected}.`
          });
      },
      ExportDefaultDeclaration(node: any) {
        check(node, node.declaration);
      },
      'Program:exit'(node: any) {
        if (owner === 'store' && !runtimeExport)
          context.report({ node, message: 'Export a feature store using defineStore.' });
      }
    };
  }
});
