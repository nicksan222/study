/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Gives tests the environment variables they declare, typed by the catalog.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Fails as a test module loads when a required variable is missing.                      │
 * │ - Names every missing variable with what to set it to.                                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only catalogued variables are readable; add new ones to `environment/catalog.ts`.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { testVariables } from './environment/catalog.ts';

export { testVariables };

export type TestVariable = keyof typeof testVariables;

const read = (name: TestVariable) => Bun.env[name] || undefined;

/** The named variables, or an error listing each missing one; call it at module top level. */
export function requireEnvironment<const Name extends TestVariable>(
  ...names: Name[]
): Readonly<Record<Name, string>> {
  const missing = names.filter((name) => !read(name));

  if (missing.length > 0)
    throw new Error(
      [
        'Missing test environment variables:',
        ...missing.map((name) => `  ${name}: ${testVariables[name]}`)
      ].join('\n')
    );

  return Object.fromEntries(names.map((name) => [name, read(name)])) as Record<Name, string>;
}

/** A variable that enables extra coverage when set. */
export function optionalEnvironment(name: TestVariable): string | undefined {
  return read(name);
}
