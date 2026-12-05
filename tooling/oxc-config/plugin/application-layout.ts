export const kebab = '[a-z0-9]+(?:-[a-z0-9]+)*';

const featureFolder = new RegExp(`^(${kebab})/`);

/** A Nest feature occupies a kebab-case folder beside the shared core. */
export function featureOf(path: string): string | undefined {
  const name = featureFolder.exec(path)?.[1];

  return name === 'core' ? undefined : name;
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

/** Resolve an import to the server's SQLite driver or its public query primitives. */
export function databasePrimitive(filename: string, source: string): boolean {
  if (!source.startsWith('.')) return false;

  const path = resolveRelative(filename.replaceAll('\\', '/'), source);

  return /\/apps\/server\/src\/core\/database\/(?:db|index)$/.test(withoutExtension(path));
}
