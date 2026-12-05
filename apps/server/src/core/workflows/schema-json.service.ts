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

type Reviver = (def: Def, value: unknown) => unknown;

const unwrap: Reviver = (def, value) => (value == null ? value : revive(def.innerType!, value));

const revivers: Readonly<Record<string, Reviver>> = {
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
  record: (def, value) => reviveRecord(value, () => def.valueType),
  object: (def, value) =>
    reviveRecord(value, (key) => (Object.hasOwn(def.shape!, key) ? def.shape![key] : undefined)),
  union: (def, value) => reviveUnion(def.options!, value)
};

function reviveRecord(value: unknown, schemaOf: (key: string) => z.ZodType | undefined): unknown {
  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.entries(value).map(([key, member]) => {
      const schema = schemaOf(key);

      return [key, schema === undefined ? member : revive(schema, member)];
    })
  );
}

/** Turns decimal strings back into bigints wherever the schema declares a bigint. */
export function revive(schema: z.ZodType, value: unknown): unknown {
  const definition: Def = schema._zod.def;

  return Object.hasOwn(revivers, definition.type)
    ? revivers[definition.type]!(definition, value)
    : value;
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

/** SHA-256 of the stored JSON representation, including decimal bigint values. */
export function jsonDigest(value: unknown): string {
  return new Bun.CryptoHasher('sha256').update(stringify(value)).digest('hex');
}

/** Parses stored JSON and validates it against `schema`, restoring its bigints. */
export function parseStored<S extends z.ZodType>(schema: S, text: string): z.infer<S> {
  return schema.parse(revive(schema, JSON.parse(text)));
}
