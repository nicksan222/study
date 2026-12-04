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

const defOf = (schema: z.ZodType): Def => (schema as unknown as { _zod: { def: Def } })._zod.def;

/** Turns decimal strings back into bigints wherever the schema declares a bigint. */
export function revive(schema: z.ZodType, value: unknown): unknown {
  const def = defOf(schema);

  switch (def.type) {
    case 'bigint':
      return typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : value;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
      return value === undefined || value === null ? value : revive(def.innerType!, value);
    case 'pipe':
      return revive(def.in!, value);
    case 'lazy':
      return revive(def.getter!(), value);
    case 'array':
      return Array.isArray(value) ? value.map((item) => revive(def.element!, item)) : value;
    case 'record':
      return isRecord(value)
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, revive(def.valueType!, v)]))
        : value;
    case 'object':
      return isRecord(value)
        ? Object.fromEntries(
            Object.entries(value).map(([k, v]) => [k, def.shape![k] ? revive(def.shape![k], v) : v])
          )
        : value;
    case 'union':
      return reviveUnion(def.options!, value);
    default:
      return value;
  }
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
