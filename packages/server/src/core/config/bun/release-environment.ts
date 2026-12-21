import type { Variable } from '@study/env';

import type { StudyEnvironment } from '../study-options.ts';
import values from './release-environment.json' with { type: 'json' };

/** Every key must name a catalogued variable. */
type Catalogued<T> = { readonly [Name in keyof T]: Name extends Variable ? string : never };

/**
 * Values a desktop release carries for variables its server process is not given, such as the
 * public OAuth clients of library sync. `desktop:runtime` fills each from the build's environment
 * in the staged server and leaves out unset ones; in source each is empty, so development reads
 * the process environment alone.
 */
const released: Catalogued<typeof values> = values;

/** The variables a release build carries. */
export const releaseVariables = Object.keys(released) as Variable[];

/** `environment` over the release values that are set: a value the process is given wins. */
export function withReleaseValues(
  environment: StudyEnvironment,
  release: StudyEnvironment = released
): StudyEnvironment {
  return {
    ...Object.fromEntries(Object.entries(release).filter(([, value]) => value)),
    ...environment
  };
}
