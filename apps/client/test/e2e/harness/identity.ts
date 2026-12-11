/** Baseline directories and files are short kebab-case names. */
export function safeName(name: string): string {
  if (name.length > 80 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))
    throw new Error(`Screenshot names are kebab-case: ${JSON.stringify(name)}`);

  return name;
}

/** The kebab-case form of a journey title, before it is checked as a baseline directory. */
function titleSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function workflowName(title: string): string {
  return safeName(titleSlug(title));
}

/** The `E2E_UPDATE` scope that `web:e2e:update --all` uses to rewrite every baseline. */
export const updateEverything = '*';
