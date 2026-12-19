function plain(value: object): boolean {
  const prototype: unknown = Object.getPrototypeOf(value);

  return prototype === Object.prototype || prototype === null;
}

function sameArray(left: readonly unknown[], right: readonly unknown[], strict: boolean): boolean {
  if (left.length !== right.length) return false;

  for (let index = 0; index < left.length; index++) {
    if (strict && index in left !== index in right) return false;

    if (!deepEquals(left[index], right[index], strict)) return false;
  }

  return true;
}

function sameRecord(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
  strict: boolean
): boolean {
  const present = (record: Record<string, unknown>) =>
    Object.keys(record).filter((key) => strict || record[key] !== undefined);
  const keys = present(left);

  return (
    keys.length === present(right).length &&
    keys.every((key) => Object.hasOwn(right, key) && deepEquals(left[key], right[key], strict))
  );
}

/**
 * Whether two values of plain data (primitives, arrays and plain objects) are structurally
 * equal. An absent property equals an `undefined` one unless
 * `strict`. Any other object equals only itself.
 */
export function deepEquals(left: unknown, right: unknown, strict = false): boolean {
  if (Object.is(left, right)) return true;

  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null)
    return false;

  if (Array.isArray(left) || Array.isArray(right))
    return Array.isArray(left) && Array.isArray(right) && sameArray(left, right, strict);

  return (
    plain(left) &&
    plain(right) &&
    sameRecord(left as Record<string, unknown>, right as Record<string, unknown>, strict)
  );
}
