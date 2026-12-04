import type { Document } from '@study/contracts';

function equalValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null)
    return false;

  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;

    return left.every((item, index) => equalValue(item, right[index]));
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord).filter((key) => leftRecord[key] !== undefined);
  const rightKeys = Object.keys(rightRecord).filter((key) => rightRecord[key] !== undefined);

  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => equalValue(leftRecord[key], rightRecord[key]))
  );
}

/** Documents are equal when their structure matches, regardless of key order. */
export function equalDocument(left: Document, right: Document) {
  return equalValue(left, right);
}
