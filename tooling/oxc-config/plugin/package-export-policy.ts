const libraryExportFacets: Readonly<Record<string, readonly string[]>> = {
  contracts: ['react', 'testing', 'react/testing'],
  db: ['testing', 'schema-builder'],
  icons: [],
  integrations: [],
  localization: [],
  testing: [
    'vitest',
    'resources',
    'process',
    'observe',
    'playwright',
    'react',
    'react/setup',
    'vite'
  ],
  theme: [],
  // Embedded app surfaces share component CSS without the full application shell reset.
  ui: ['theme.css', 'styles.css', 'presentation.css']
};

const applicationExportFacets: Readonly<Record<string, readonly string[]>> = {
  server: ['testing', 'testing/control'],
  client: [],
  tooling: ['development/rpc-proxy']
};

function explicitSourceTarget(prefix: string, value: unknown): boolean {
  return (
    typeof value === 'string' &&
    value.startsWith(prefix) &&
    !value.includes('*') &&
    !value.split('/').includes('..')
  );
}

type PackageScope = {
  readonly name: string;
  readonly library: boolean;
  readonly sourcePrefix: string;
};

function packageScope(path: string, exportsValue: unknown): PackageScope | undefined {
  const library = path.startsWith('packages/');
  const application = path === 'apps/server' || path === 'apps/client' || path === 'tooling';

  if ((!library && !application) || (application && exportsValue === undefined)) return undefined;

  return {
    name: path.split('/').at(-1)!,
    library,
    sourcePrefix: path === 'tooling' ? './scripts/' : './src/'
  };
}

function exportMap(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function exportKeys(library: boolean, facets: readonly string[]): Set<string> {
  const keys = new Set(facets.map((facet) => (facet === '.' ? '.' : `./${facet}`)));

  if (library) keys.add('.');

  return keys;
}

function exportEntryIssues(
  path: string,
  key: string,
  target: unknown,
  allowed: ReadonlySet<string>,
  sourcePrefix: string
): string[] {
  if (!allowed.has(key))
    return [`${path}: ${key} is not an approved package export; use the package root.`];

  if (!explicitSourceTarget(sourcePrefix, target))
    return [`${path}: ${key} must target an explicit source file inside its workspace.`];

  return [];
}

function sourcePrefix(path: string, key: string, fallback: string): string {
  if (path !== 'apps/server') return fallback;

  if (key === './testing/control') return './test/testing/control/';

  return key === './testing' ? './test/testing/' : fallback;
}

/** Keep package export maps consistent with the shared root-first import policy. */
export function packageExportIssues(path: string, exportsValue: unknown): string[] {
  const scope = packageScope(path, exportsValue);

  if (!scope) return [];

  const facets = scope.library
    ? libraryExportFacets[scope.name]
    : applicationExportFacets[scope.name];

  if (!facets) return [`${path}: define its public exports in the central package export policy.`];

  const exports = exportMap(exportsValue);
  const issues =
    scope.library && !('.' in exports)
      ? [`${path}: expose ordinary public APIs through the package root export.`]
      : [];
  const allowed = exportKeys(scope.library, facets);

  for (const [key, target] of Object.entries(exports))
    issues.push(
      ...exportEntryIssues(path, key, target, allowed, sourcePrefix(path, key, scope.sourcePrefix))
    );

  return issues;
}
