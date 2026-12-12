import { z } from 'zod';

import type { JsonValue } from '../../../api/json.ts';

/** A tool result as JSON the model can read; integers outside JSON numbers become strings. */
export function modelJson(value: unknown): JsonValue {
  return decodeJson(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'bigint' ? item.toString() : item
    ) ?? 'null'
  );
}

const jsonSchema = z.json();

/** The JSON value `text` holds. */
export function decodeJson(text: string): JsonValue {
  return jsonSchema.parse(JSON.parse(text));
}

/** Stable text of a JSON value, independent of object key order. */
export function sortedJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(sortedJson).join(',')}]`;

  if (value !== null && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .filter((key) => Reflect.get(value, key) !== undefined)
      .map((key) => `${JSON.stringify(key)}:${sortedJson(Reflect.get(value, key))}`)
      .join(',')}}`;

  return JSON.stringify(value) ?? 'null';
}
