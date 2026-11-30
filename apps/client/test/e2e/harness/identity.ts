export function safeName(name: string): string {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(name)) throw new Error('Unsafe screenshot name');

  return name;
}

/** The kebab-case form of a journey title, before it is checked as a baseline directory. */
export function titleSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function workflowName(title: string): string {
  return safeName(titleSlug(title));
}
