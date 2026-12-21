/** The values a desktop release carries for the variables its staged server lists. */
import { optionalEnvironment } from '@study/env';
import type { Variable } from '@study/env';

/** Each variable `listed` names that `read` sets; unset and empty ones are left out. */
export function releaseValues(
  listed: Readonly<Record<string, unknown>>,
  read: (name: Variable) => string | undefined = optionalEnvironment
): Record<string, string> {
  return Object.fromEntries(
    Object.keys(listed).flatMap((name) => {
      const value = read(name as Variable);

      return value ? [[name, value]] : [];
    })
  );
}
