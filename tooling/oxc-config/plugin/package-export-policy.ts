const libraryExportFacets: Readonly<Record<string, readonly string[]>> = {
  consent: [],
  env: [],
  icons: [],
  localization: [],
  theme: [],
  // Embedded app surfaces share component CSS without the full application shell reset.
  ui: ['theme.css', 'styles.css', 'presentation.css']
};

const applicationExportFacets: Readonly<Record<string, readonly string[]>> = {
  server: [
    'api',
    // The Web Worker entry of an app that runs the server in the browser.
    'port',
    'testing',
    'testing/ai-mock',
    'testing/control',
    'testing/seed',
    'testing/support',
    'theme-css'
  ],
  // Apps build the client with `./vite` and declare their server with `./backend`.
  client: ['vite', 'backend'],
  tooling: ['development/rpc-proxy', 'seed/statements', 'testing/capture-fonts', 'testing/unit']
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
  const application =
    path === 'packages/server' || path === 'packages/client' || path === 'tooling';
  const library = !application && path.startsWith('packages/');

  if (
    (!library && !application) ||
    (!library && path !== 'packages/server' && exportsValue === undefined)
  )
    return undefined;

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

function facetPrefix(path: string, key: string, fallback: string): string {
  if (path === 'tooling' && key.startsWith('./testing/')) return './testing/';

  if (path === 'packages/client' && key === './vite') return './';

  if (path !== 'packages/server') return fallback;

  if (key === './api') return './src/api/';

  if (!key.startsWith('./testing')) return fallback;

  return key === './testing/control' ? './test/testing/control/' : './test/testing/';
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

  if (path === 'packages/server' && !Object.hasOwn(exports, './api'))
    issues.push(`${path}: expose the public application API through ./api.`);

  const allowed = exportKeys(scope.library, facets);

  for (const [key, target] of Object.entries(exports))
    issues.push(
      ...exportEntryIssues(path, key, target, allowed, facetPrefix(path, key, scope.sourcePrefix))
    );

  return issues;
}
