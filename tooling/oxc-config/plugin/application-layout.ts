export const kebab = '[a-z0-9]+(?:-[a-z0-9]+)*';

const featureFolder = new RegExp(`^(${kebab})/`);

/** A Nest feature occupies a kebab-case folder beside the shared core and API. */
export function featureOf(path: string): string | undefined {
  const name = featureFolder.exec(path)?.[1];

  return name === 'core' || name === 'api' ? undefined : name;
}

const sharedApi = new RegExp(`^api/(?:ai/)?${kebab}$`);

const featureContract = new RegExp(`^(?:${kebab}/)*(${kebab})/\\1\\.contract$`);

const featureApiModel = new RegExp(
  `^(?:${kebab}/)+(?:dto/${kebab}\\.(?:dto|validation)|entities/${kebab}\\.(?:entity|validation)|support/${kebab}\\.shared)$`
);

/** Whether a path inside server/src belongs to the browser-compatible contract graph. */
export function publicServerApi(path: string): boolean {
  const module = withoutExtension(path);

  return (
    sharedApi.test(module) ||
    (featureOf(module) !== undefined &&
      (featureContract.test(module) || featureApiModel.test(module)))
  );
}

/** The file path below a workspace folder such as `/packages/server/src/`, or null outside it. */
export function pathBelow(filename: string, marker: string): string | null {
  const normalized = filename.replaceAll('\\', '/');
  const index = normalized.lastIndexOf(marker);

  return index < 0 ? null : normalized.slice(index + marker.length);
}

/** Server source a validation rule inspects: below server/src, outside the API and tests. */
export function serverSource(filename: string): string | null {
  const path = pathBelow(filename, '/packages/server/src/');

  if (path === null || publicServerApi(path) || /^(?:api|testing)\//.test(path)) return null;

  return /\.(?:spec|test)\.ts$/.test(path) ? null : path;
}

/** `sign-in-callback` as `SignInCallback`. */
export function pascalCase(name: string): string {
  return name
    .split('-')
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('');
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

const coreAlias = new RegExp(`^#core/((?:${kebab}/)*${kebab}(?:\\.${kebab})*)$`);

/** Resolves the server package's extensionless Core aliases and relative source imports. */
export function serverImportTarget(filename: string, source: string): string | null {
  if (source.startsWith('.')) {
    const resolved = resolveRelative(filename.replaceAll('\\', '/'), source);
    const target = pathBelow(resolved, '/packages/server/src/');

    return target === null ? null : withoutExtension(target);
  }

  if (pathBelow(filename, '/packages/server/') === null) return null;

  if (source === '#core') return 'core/core.module';

  if (source === '#core/ai') return 'core/ai/index';

  const suffix = coreAlias.exec(source)?.[1];

  return suffix && withoutExtension(suffix) === suffix ? `core/${suffix}` : null;
}

/** Resolve an import to the server's SQLite driver or its public query primitives. */
export function databasePrimitive(filename: string, source: string): boolean {
  const target = serverImportTarget(filename, source);

  return target === 'core/database/db' || target === 'core/database/index';
}
