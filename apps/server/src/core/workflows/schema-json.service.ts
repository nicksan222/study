import type { z } from 'zod';

/**
 * JSON storage for schema-described values. Bigints are written as decimal strings and restored
 * only where the schema declares a bigint, so ordinary numeric strings stay strings.
 */

interface Def {
  readonly type: string;
  readonly shape?: Record<string, z.ZodType>;
  readonly innerType?: z.ZodType;
  readonly element?: z.ZodType;
  readonly valueType?: z.ZodType;
  readonly in?: z.ZodType;
  readonly options?: readonly z.ZodType[];
  readonly getter?: () => z.ZodType;
}

const defOf = (schema: z.ZodType): Def => schema._zod.def;

type Restore = (def: Def, value: unknown) => unknown;

const unwrap: Restore = (def, value) =>
  value === undefined || value === null ? value : revive(def.innerType!, value);

const restore: Readonly<Record<string, Restore>> = {
  bigint: (_def, value) =>
    typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : value,
  optional: unwrap,
  nullable: unwrap,
  default: unwrap,
  readonly: unwrap,
  pipe: (def, value) => revive(def.in!, value),
  lazy: (def, value) => revive(def.getter!(), value),
  array: (def, value) =>
    Array.isArray(value) ? value.map((item) => revive(def.element!, item)) : value,
  record: (def, value) =>
    isRecord(value)
      ? Object.fromEntries(
          Object.entries(value).map(([key, item]) => [key, revive(def.valueType!, item)])
        )
      : value,
  object: (def, value) =>
    isRecord(value)
      ? Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            def.shape![key] ? revive(def.shape![key], item) : item
          ])
        )
      : value,
  union: (def, value) => reviveUnion(def.options!, value)
};

/** Turns decimal strings back into bigints wherever the schema declares a bigint. */
export function revive(schema: z.ZodType, value: unknown): unknown {
  const def = defOf(schema);

  return Object.hasOwn(restore, def.type) ? restore[def.type]!(def, value) : value;
}

/** Picks the first option the revived value satisfies; discriminated unions match on their literal. */
function reviveUnion(options: readonly z.ZodType[], value: unknown): unknown {
  for (const option of options) {
    const candidate = revive(option, value);

    if (option.safeParse(candidate).success) return candidate;
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A JSON-compatible copy of `value` with bigints as decimal strings. */
export function jsonSafe(value: unknown): unknown {
  return JSON.parse(stringify(value));
}

/** `JSON.stringify` with bigints as decimal strings. */
export function stringify(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item
  );
}

/** Parses stored JSON and validates it against `schema`, restoring its bigints. */
export function parseStored<S extends z.ZodType>(schema: S, text: string): z.infer<S> {
  return schema.parse(revive(schema, JSON.parse(text)));
}
