/** Resolves a relative or absolute POSIX specifier against a directory. */
function resolve(directory: string, source: string): string {
  const segments: string[] = [];

  for (const segment of (source.startsWith('/') ? source : `${directory}/${source}`).split('/')) {
    if (segment === '..') segments.pop();
    else if (segment && segment !== '.') segments.push(segment);
  }

  return `/${segments.join('/')}`;
}

export function webFile(filename: string): string | undefined {
  const path = filename.replaceAll('\\', '/');
  const marker = '/packages/client/src/';
  const index = path.lastIndexOf(marker);

  if (index < 0 || /\.(?:test|spec)\.[cm]?[jt]sx?$|\/(?:test|tests|__tests__)\//.test(path))
    return undefined;

  return path.slice(index + marker.length);
}

export function webTarget(filename: string, source: string): string | undefined {
  if (!source.startsWith('.') && !source.startsWith('/') && !source.startsWith('#client/'))
    return undefined;

  const marker = '/packages/client/src/';
  const path = filename.replaceAll('\\', '/');
  const root = path.slice(0, path.lastIndexOf(marker) + marker.length);
  const resolved = source.startsWith('#client/')
    ? resolve(root, source.slice('#client/'.length))
    : resolve(path.slice(0, path.lastIndexOf('/')), source);

  return resolved.startsWith(root)
    ? resolved.slice(root.length).replace(/\.[cm]?[jt]sx?$/, '')
    : undefined;
}

export function typeOnly(node: any): boolean {
  return (
    node.importKind === 'type' ||
    node.exportKind === 'type' ||
    (node.specifiers?.length > 0 &&
      node.specifiers.every(
        (item: any) => item.importKind === 'type' || item.exportKind === 'type'
      ))
  );
}
