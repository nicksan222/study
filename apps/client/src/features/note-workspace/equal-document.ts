import type { Document } from '@study/contracts';

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function equalArray(left: unknown[], right: unknown): boolean {
  return (
    Array.isArray(right) &&
    left.length === right.length &&
    left.every((item, index) => equalValue(item, right[index]))
  );
}

function equalValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  if (!isObject(left) || !isObject(right)) return false;

  if (Array.isArray(left)) return equalArray(left, right);

  if (Array.isArray(right)) return false;

  const leftKeys = Object.keys(left).filter((key) => left[key] !== undefined);
  const rightKeys = Object.keys(right).filter((key) => right[key] !== undefined);

  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => equalValue(left[key], right[key]))
  );
}

/** Documents are equal when their structure matches, regardless of key order. */
export function equalDocument(left: Document, right: Document) {
  return equalValue(left, right);
}
