/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Reads the environment variables named in the catalog, typed by it.                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Fails before any work when a required variable is missing, naming each one with what   │
 * │   to set it to.                                                                          │
 * │ - Treats an empty value as unset.                                                        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only catalogued variables are readable; add new ones to `catalog.ts`.                    │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { variables } from './catalog.ts';

export { variables };

export type Variable = keyof typeof variables;

const read = (name: Variable) => Bun.env[name] || undefined;

/** The named variables, or an error listing each missing one; call it before doing any work. */
export function requireEnvironment<const Name extends Variable>(
  ...names: Name[]
): Readonly<Record<Name, string>> {
  const missing = names.filter((name) => !read(name));

  if (missing.length > 0)
    throw new Error(
      [
        'Missing environment variables:',
        ...missing.map((name) => `  ${name}: ${variables[name]}`)
      ].join('\n')
    );

  return Object.fromEntries(names.map((name) => [name, read(name)])) as Record<Name, string>;
}

/** A variable that changes behavior when set. */
export function optionalEnvironment(name: Variable): string | undefined {
  return read(name);
}
