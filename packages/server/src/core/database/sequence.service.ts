/** Keep predicates on one transaction sequential and short-circuit as soon as possible. */
export async function someAsync<T>(
  values: readonly T[],
  predicate: (value: T) => Promise<boolean>
): Promise<boolean> {
  for (const value of values) if (await predicate(value)) return true;

  return false;
}

export async function everyAsync<T>(
  values: readonly T[],
  predicate: (value: T) => Promise<boolean>
): Promise<boolean> {
  for (const value of values) if (!(await predicate(value))) return false;

  return true;
}

export async function filterAsync<T>(
  values: readonly T[],
  predicate: (value: T) => Promise<boolean>
): Promise<T[]> {
  const result: T[] = [];

  for (const value of values) if (await predicate(value)) result.push(value);

  return result;
}
