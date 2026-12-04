/** Feature folders shared by the application server and its contract package. */
export const features = [
  'auth',
  'integrations',
  'learning',
  'materials',
  'notes',
  'pages',
  'projects',
  'recordings',
  'settings',
  'sources',
  'system',
  'themes',
  'voice',
  'workflows'
] as const;

export const kebab = '[a-z0-9]+(?:-[a-z0-9]+)*';

const featureNames: ReadonlySet<string> = new Set(features);

/** The first path segment when it names a feature folder. */
export function featureOf(path: string): string | undefined {
  const [first] = path.split('/');

  return first !== undefined && featureNames.has(first) ? first : undefined;
}

/** The file path below a workspace folder such as `/apps/server/src/`, or null outside it. */
export function pathBelow(filename: string, marker: string): string | null {
  const normalized = filename.replaceAll('\\', '/');
  const index = normalized.lastIndexOf(marker);

  return index < 0 ? null : normalized.slice(index + marker.length);
}

/** Resolves a relative specifier against a slash-separated file path without touching disk. */
export function resolveRelative(file: string, source: string): string {
  const parts = file.split('/').slice(0, -1);

  for (const part of source.replaceAll('\\', '/').split('/')) {
    if (part === '..') {
      if (parts.length === 0 || parts.at(-1) === '..') parts.push('..');
      else parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }

  return parts.join('/');
}

/** Removes a TypeScript or JavaScript extension from a module path. */
export function withoutExtension(path: string): string {
  return path.replace(/\.[cm]?[jt]sx?$/, '');
}

/**
 * Visits every static and dynamic module edge of a file: imports, re-exports, import types
 * and `import()` expressions with literal specifiers.
 */
export function moduleSources(
  check: (node: any, source: string, typeOnly: boolean) => void
): Record<string, (node: any) => void> {
  const literal = (node: any): string | undefined =>
    node?.type === 'Literal' && typeof node.value === 'string' ? node.value : undefined;

  const declaration = (node: any) => {
    const source = literal(node.source);

    if (source === undefined) return;

    const specifiers: any[] = node.specifiers ?? [];
    const typeOnly =
      node.importKind === 'type' ||
      node.exportKind === 'type' ||
      (specifiers.length > 0 &&
        specifiers.every(
          (specifier) => specifier.importKind === 'type' || specifier.exportKind === 'type'
        ));

    check(node, source, typeOnly);
  };

  return {
    ImportDeclaration: declaration,
    ExportNamedDeclaration: declaration,
    ExportAllDeclaration: declaration,
    ImportExpression(node: any) {
      const source = literal(node.source);

      if (source !== undefined) check(node, source, false);
    },
    TSImportType(node: any) {
      const source = literal(node.argument?.literal ?? node.argument ?? node.source);

      if (source !== undefined) check(node, source, true);
    }
  };
}
