/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Reads the environment variables named in the catalog, typed by it.                 │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Fails before any work when a required variable is missing, naming each one with what   │
 * │   to set it to.                                                                          │
 * │ - Treats an empty value as unset.                                                        │
 * │ - Builds child process environments and sets variables, so no other code touches the     │
 * │   process environment.                                                                   │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Only catalogued variables are readable or settable; add new ones to `catalog.ts`.        │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */

import { variables } from './catalog.ts';

export type Variable = keyof typeof variables;

// A runtime without Bun has no process environment: every variable reads as unset.
const environment: Record<string, string | undefined> = typeof Bun === 'undefined' ? {} : Bun.env;

const read = (name: Variable) => environment[name] || undefined;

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

/** Every catalogued variable that is set, for a host that hands the environment on as a whole. */
export function catalogEnvironment(): Partial<Record<Variable, string>> {
  return Object.fromEntries(
    Object.keys(variables).flatMap((name) => {
      const value = read(name as Variable);

      return value === undefined ? [] : [[name, value]];
    })
  );
}

/** Sets a variable for this process and the processes it starts; `undefined` removes it. */
export function setEnvironment(name: Variable, value: string | undefined) {
  if (value === undefined) delete environment[name];
  else environment[name] = value;
}

/**
 * This process's environment with `overrides` applied, for a child process. An `undefined`
 * override removes the variable. Overrides may name variables Study only passes on.
 */
export function inheritedEnvironment(
  overrides: Readonly<Record<string, string | undefined>> = {}
): Record<string, string> {
  const merged: Record<string, string | undefined> = { ...environment, ...overrides };

  return Object.fromEntries(
    Object.entries(merged).filter((entry): entry is [string, string] => entry[1] !== undefined)
  );
}
