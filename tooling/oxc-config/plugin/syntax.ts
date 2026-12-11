import type { ESTree } from 'vite-plus/lint/plugins';

import { binding } from './lexical-bindings.ts';

export function isUndefinedExpression(context: any, node: any): boolean {
  return (
    (node.type === 'Identifier' &&
      node.name === 'undefined' &&
      !binding(context, node)?.defs.length) ||
    (node.type === 'UnaryExpression' && node.operator === 'void')
  );
}

export function propertyName(node: any): string | null {
  return node?.type === 'Identifier'
    ? node.name
    : node?.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : null;
}

/** Resolves identifiers to the syntax node that declares them in the current file. */
export function declarations(context: any) {
  return { definition: (node: any): any => binding(context, node)?.defs[0]?.node ?? null };
}

export type Declarations = ReturnType<typeof declarations>;

export function property(node: any, name: string): any {
  if (node?.type !== 'ObjectExpression') return undefined;

  for (let index = node.properties.length - 1; index >= 0; index--) {
    const item = node.properties[index];

    if (item.type === 'SpreadElement' || (item.computed && item.key.type !== 'Literal'))
      return undefined;

    if (matchingProperty(item, name)) return item.value;
  }

  return undefined;
}

function syntaxNode(value: unknown): value is ESTree.Node {
  return (
    value !== null &&
    typeof value === 'object' &&
    'type' in value &&
    typeof (value as { type: unknown }).type === 'string'
  );
}

export function walk(node: ESTree.Node, visit: (node: ESTree.Node) => void): void {
  visit(node);

  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;

    const children: unknown[] = Array.isArray(value) ? value : [value];

    for (const child of children) if (syntaxNode(child)) walk(child, visit);
  }
}

function matchingProperty(item: any, name: string): boolean {
  return (
    item.type === 'Property' &&
    ((!item.computed && item.key.type === 'Identifier' && item.key.name === name) ||
      (item.key.type === 'Literal' && item.key.value === name))
  );
}
