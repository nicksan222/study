import { pathBelow, resolveRelative, withoutExtension } from './application-layout.ts';
import {
  binding,
  destructuredPath,
  constantDeclarator,
  runtimeImport,
  staticMember,
  enterNode,
  stringLiteral
} from './lexical-bindings.ts';
import { requireBindings } from './require-bindings.ts';

function serverPath(filename: string): string | null {
  return pathBelow(filename, '/apps/server/src/');
}

/** Resolves a relative specifier to a module path below `apps/server/src`. */
function targetPath(filename: string, source: string): string | null {
  const file = serverPath(filename);

  if (file === null || !source.startsWith('.')) return null;

  return withoutExtension(resolveRelative(file, source));
}

export function moduleEdges(
  context: any,
  check: (node: any, source: string | null, typeOnly: boolean) => void
) {
  const literal = (node: any) => stringLiteral(node) ?? null;
  const requireFunction = requireBindings(context);

  const edge = check;

  return {
    TSImportType(node: any) {
      edge(node, literal(node.argument?.literal ?? node.argument ?? node.source), true);
    },
    ImportDeclaration(node: any) {
      edge(
        node,
        node.source.value,
        node.importKind === 'type' ||
          (node.specifiers.length > 0 &&
            node.specifiers.every(
              (s: any) => s.type === 'ImportSpecifier' && s.importKind === 'type'
            ))
      );
    },
    ExportNamedDeclaration(node: any) {
      if (node.source)
        edge(
          node,
          node.source.value,
          node.exportKind === 'type' ||
            (node.specifiers.length > 0 &&
              node.specifiers.every((s: any) => s.exportKind === 'type'))
        );
    },
    ExportAllDeclaration(node: any) {
      edge(node, node.source.value, node.exportKind === 'type');
    },
    ImportExpression(node: any) {
      edge(node, literal(node.source), false);
    },
    TSImportEqualsDeclaration(node: any) {
      if (node.moduleReference?.type === 'TSExternalModuleReference')
        edge(node, literal(node.moduleReference.expression), node.importKind === 'type');
    },
    CallExpression(node: any) {
      if (!requireFunction(node.callee)) return;

      edge(node, literal(node.arguments[0]), false);
    }
  };
}

/** Resolve runtime imports through lexical const aliases without trusting identifier spelling. */
export function importedValue(
  context: any,
  node: any,
  seen = new Set<any>()
): { source: string; target: string | null; name: string } | null {
  if (!enterNode(node, seen)) return null;

  if (
    [
      'TSAsExpression',
      'TSSatisfiesExpression',
      'TSNonNullExpression',
      'ParenthesizedExpression'
    ].includes(node.type)
  )
    return importedValue(context, node.expression, seen);

  if (node.type === 'Identifier') {
    const def = binding(context, node)?.defs[0]?.node;

    const direct = directImport(context, def);

    if (direct) return direct;

    return aliasedImport(context, node, def, seen);
  }

  if (staticMember(node)) {
    const base = importedValue(context, node.object, seen);
    const name = node.property.name ?? node.property.value;

    return base && typeof name === 'string'
      ? exportedValue(base, [base.name, name].filter(Boolean).join('.'))
      : null;
  }

  return null;
}

function specifierName(specifier: any): string | undefined {
  return (
    specifier.imported?.name ??
    specifier.imported?.value ??
    specifier.local?.name ??
    specifier.local?.value
  );
}

function runtimeImportName(specifier: any): string {
  if (specifier.type === 'ImportNamespaceSpecifier') return '';

  if (specifier.type === 'ImportDefaultSpecifier') return 'default';

  return specifierName(specifier)!;
}

function directImport(context: any, def: any): ReturnType<typeof importedValue> {
  if (!runtimeImport(def)) return null;

  const source = def.parent.source.value;

  return {
    source,
    target: targetPath(context.filename, source),
    name: runtimeImportName(def)
  };
}

function exportedValue(base: NonNullable<ReturnType<typeof importedValue>>, name: string) {
  return { ...base, name };
}

function aliasedImport(
  context: any,
  node: any,
  def: any,
  seen: Set<any>
): ReturnType<typeof importedValue> {
  if (constantDeclarator(def)) {
    const base = importedValue(context, def.init, seen);

    if (!base || def.id.type === 'Identifier') return base;

    const names = destructuredPath(def.id, node.name, []);

    return names ? exportedValue(base, [base.name, ...names].filter(Boolean).join('.')) : null;
  }

  return null;
}
