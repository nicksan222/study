import { canonicalImport } from './architecture-imports.ts';
import { binding, constantDeclarator, enterNode } from './lexical-bindings.ts';

/** Follows wrappers and constant bindings to the expression or function a value names. */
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

/** Whether a callee is the canonical `defineStore` factory. */
export function isStoreFactory(context: any, node: any): boolean {
  return canonicalImport(context, node, 'define-store', 'defineStore');
}
