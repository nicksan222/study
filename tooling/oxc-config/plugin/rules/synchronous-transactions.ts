/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Keep transaction callbacks attached to the transaction that runs them.             │
 * │                                                                                          │
 * │ Prevents:                                                                                │
 * │ Live transactions await their callback before committing, so Promise work must be        │
 * │ awaited or returned. Snapshot transactions on `Db` stay synchronous. The rule follows    │
 * │ database handles through constructor injection, typed arguments and local aliases.       │
 * │                                                                                          │
 * │ Allowed:                                                                                 │
 * │   await this.database.transaction(changes, async (tx) => this.repository.save(tx, n));   │
 * │                                                                                          │
 * │ Rejected:                                                                                │
 * │   this.database.transaction(changes, (tx) => this.repository.load(tx).then(save));       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { defineRule } from 'vite-plus/lint/plugins';

import { databasePrimitive, serverImportTarget } from '../application-layout.ts';
import {
  binding,
  constantDeclarator,
  enterNode,
  imported,
  memberName as property
} from '../lexical-bindings.ts';
import { walk } from '../syntax.ts';

const message =
  'Await database work inside live transactions and keep snapshot transactions synchronous.';

const boundaries = new Set(['transaction', 'read', 'snapshot']);

export function production(filename: string): boolean {
  return (
    /\/packages\/server\/src\//.test(filename.replaceAll('\\', '/')) &&
    !/\.(?:test|spec)\.[cm]?[jt]sx?$|\/testing\//.test(filename.replaceAll('\\', '/'))
  );
}

/** The qualified type name split into its root identifier and member path. */
function typeNameParts(typeName: any): { root: any; members: string[] } {
  let root = typeName;
  const members: string[] = [];

  while (root?.type === 'TSQualifiedName') {
    members.unshift(root.right.name);
    root = root.left;
  }

  return { root, members };
}

/** The exported name an import binding refers to, following a namespace to its first member. */
function importedTypeName(definition: any, members: readonly string[]): string | undefined {
  if (definition.type === 'ImportSpecifier')
    return definition.imported.name ?? definition.imported.value;

  return definition.type === 'ImportNamespaceSpecifier' ? members[0] : undefined;
}

/** Whether `name` imported from `source` is a database handle type. */
function databaseImport(context: any, source: string, name: string | undefined): boolean {
  const target = serverImportTarget(context.filename, source);
  const handles = ['DatabaseService', 'Transaction'];

  if (databasePrimitive(context.filename, source))
    return ['Db', 'DbTransaction', ...(target === 'core/database/index' ? handles : [])].includes(
      name ?? ''
    );

  return target === 'core/database/database.service' && handles.includes(name ?? '');
}

/** Whether a type annotation names `DatabaseService`, `Transaction` or a database handle. */
export function databaseType(context: any, annotation: any, seen = new Set<any>()): boolean {
  const type = annotation?.type === 'TSTypeAnnotation' ? annotation.typeAnnotation : annotation;

  if (!enterNode(type, seen) || type?.type !== 'TSTypeReference') return false;

  const { root, members } = typeNameParts(type.typeName);

  return typeDefinition(context, binding(context, root)?.defs[0]?.node, members, seen);
}

/** Follow a type name's definition through aliases to the import that declares it. */
function typeDefinition(context: any, definition: any, members: string[], seen: Set<any>): boolean {
  if (!definition) return false;

  if (definition.type === 'TSTypeAliasDeclaration')
    return databaseType(context, definition.typeAnnotation, seen);

  const declaration = definition.parent;

  return (
    declaration?.type === 'ImportDeclaration' &&
    databaseImport(context, declaration.source.value, importedTypeName(definition, members))
  );
}

/** `this.<name>` declared by a typed constructor parameter property or class field. */
function injectedOwner(context: any, node: any): boolean {
  const name = property(node);
  let owner = node.parent;

  while (owner && owner.type !== 'ClassBody') owner = owner.parent;

  for (const member of owner?.body ?? []) {
    if (member.type === 'PropertyDefinition' && property({ property: member.key }) === name)
      return databaseType(context, member.typeAnnotation);

    const declared = constructorProperty(member, name);

    if (declared) return databaseType(context, declared.typeAnnotation);
  }

  return false;
}

function constructorProperty(member: any, name: string | null | undefined): any {
  if (member.type !== 'MethodDefinition' || member.kind !== 'constructor') return null;

  return member.value.params
    .map((parameter: any) =>
      parameter.type === 'TSParameterProperty' ? parameter.parameter : null
    )
    .find((declared: any) => declared?.type === 'Identifier' && declared.name === name);
}

export function typedOwner(context: any, node: any, seen = new Set<any>()): boolean {
  if (!enterNode(node, seen)) return false;

  if (node.type === 'ThisExpression')
    return context.filename
      .replaceAll('\\', '/')
      .endsWith('/packages/server/src/core/database/database.service.ts');

  if (node.type === 'MemberExpression')
    return node.object.type === 'ThisExpression'
      ? injectedOwner(context, node) || typedOwner(context, node.object, seen)
      : typedOwner(context, node.object, seen);

  if (node.type !== 'Identifier') return false;

  return (
    binding(context, node)?.defs.some((definition: any) => {
      const declaration = definition.node;

      if (
        databaseType(
          context,
          declaration.type === 'VariableDeclarator'
            ? declaration.id.typeAnnotation
            : definition.name?.typeAnnotation
        )
      )
        return true;

      if (definition.type === 'Parameter') return workParameter(context, definition, seen);

      if (constantDeclarator(declaration) && declaration.id.type === 'Identifier')
        return (
          openedDatabase(context, declaration.init) || typedOwner(context, declaration.init, seen)
        );

      return false;
    }) ?? false
  );
}

/** The first parameter of a callback passed to a recognized transaction boundary. */
function workParameter(context: any, definition: any, seen: Set<any>): boolean {
  const fn = definition.node;

  if (fn.params?.[0] !== definition.name) return false;

  const call = fn.parent;

  return (
    call?.type === 'CallExpression' &&
    call.arguments.at(-1) === fn &&
    boundaries.has(property(call.callee) ?? '') &&
    typedOwner(context, call.callee.object, seen)
  );
}

function openedDatabase(context: any, init: any): boolean {
  return (
    init?.type === 'CallExpression' &&
    property(init.callee) === 'open' &&
    imported(
      context,
      init.callee.object,
      (source) => databasePrimitive(context.filename, source),
      'Db'
    )
  );
}

function transaction(context: any, node: any): boolean {
  return (
    node?.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    boundaries.has(property(node.callee) ?? '') &&
    typedOwner(context, node.callee.object)
  );
}

function callbackTarget(context: any, node: any, seen = new Set<any>()): any {
  if (!enterNode(node, seen)) return;

  if (['FunctionExpression', 'ArrowFunctionExpression', 'FunctionDeclaration'].includes(node.type))
    return node;

  if (node.type !== 'Identifier') return;

  const definition = binding(context, node)?.defs[0];

  if (definition?.type === 'FunctionName' && definition.node.type === 'FunctionDeclaration')
    return definition.node;

  if (constantDeclarator(definition?.node))
    return callbackTarget(context, definition.node.init, seen);
}

export function transactionCallbacks(context: any, program: any): Set<any> {
  const callbacks = new Set<any>();

  walk(program, (node: any) => {
    if (!transaction(context, node)) return;

    const callback = callbackTarget(context, (node as any).arguments.at(-1));

    if (callback) callbacks.add(callback);
  });

  return callbacks;
}

export function transactionBody(_context: any, node: any, callbacks: Set<any>): boolean {
  let current = node.parent;

  while (current) {
    if (
      ['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'].includes(
        current.type
      )
    )
      return callbacks.has(current);

    current = current.parent;
  }

  return false;
}

/** `.then`/`.catch` chains and static calls on the global `Promise`. */
function promiseCall(context: any, node: any): boolean {
  const method = property(node.callee);

  if (method === 'then' || method === 'catch') return true;

  const object = node.callee.object;

  return object?.name === 'Promise' && !binding(context, object)?.defs.length;
}

export default defineRule({
  meta: { type: 'problem' },
  create(context) {
    if (!production(context.filename)) return {};

    let callbacks = new Set<any>();

    function deferred(node: any, seen = new Set<any>()): boolean {
      if (!enterNode(node, seen)) return false;

      if (node.type === 'Identifier') {
        const definition = binding(context, node)?.defs[0]?.node;

        return constantDeclarator(definition) && deferred(definition.init, seen);
      }

      if (node.type === 'NewExpression')
        return node.callee.name === 'Promise' && !binding(context, node.callee)?.defs.length;

      return node.type === 'CallExpression' && promiseCall(context, node);
    }

    return {
      Program(node) {
        callbacks = transactionCallbacks(context, node);
      },
      CallExpression(node) {
        if (!transaction(context, node)) return;

        const callback = callbackTarget(context, node.arguments.at(-1));

        // The synchronous Db.transaction takes only the callback. Live transactions
        // take a dependency list first and await the callback before committing.
        const snapshot =
          property(node.callee) === 'transaction' &&
          node.arguments.length === 1 &&
          !context.filename.replaceAll('\\', '/').endsWith('/core/database/database.service.ts');

        if ((snapshot && callback?.async) || deferred(callback?.body))
          context.report({ node: callback, message });
      },
      ReturnStatement(node) {
        if (transactionBody(context, node, callbacks) && deferred(node.argument))
          context.report({ node, message });
      }
    };
  }
});
