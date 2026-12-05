import type { JsonValue } from '@study/contracts';
import { z } from 'zod';

const converted = new WeakMap<z.ZodType, z.ZodType>();

const digits = /^\d+$/;

function rebuild(schema: z.ZodType): z.ZodType {
  const def = schema._zod.def;

  switch (def.type) {
    case 'bigint':
      return z.codec(z.string().regex(digits), schema as z.ZodType<bigint, bigint>, {
        decode: (value) => BigInt(value),
        encode: (value) => value.toString()
      });
    case 'object':
      return rebuildObject(schema as z.ZodObject);
    case 'optional':
      return modelInput((schema as z.ZodOptional).unwrap() as z.ZodType).optional();
    case 'nullable':
      return modelInput((schema as z.ZodNullable).unwrap() as z.ZodType).nullable();
    case 'default':
      return modelInput((schema as z.ZodDefault).unwrap() as z.ZodType).default(
        (schema as z.ZodDefault)._zod.def.defaultValue as never
      );
    case 'array':
      return rebuildArray(schema as z.ZodArray);
    case 'union':
      return z.union(
        (schema as z.ZodUnion).options.map((option) => modelInput(option as z.ZodType))
      );
    case 'pipe': {
      const pipe = schema as z.ZodPipe;
      const input = modelInput(pipe.in as z.ZodType);

      return input === pipe.in ? schema : input.pipe(pipe.out as z.ZodType);
    }
    default:
      return schema;
  }
}

function rebuildObject(object: z.ZodObject): z.ZodType {
  const shape = Object.fromEntries(
    Object.entries(object.shape).map(([key, value]) => [key, modelInput(value as z.ZodType)])
  );
  const catchall = object._zod.def.catchall as z.ZodType | undefined;
  const rebuilt = z
    .object(shape)
    .check(...((object._zod.def.checks ?? []) as z.core.$ZodCheck<Record<string, unknown>>[]));

  return catchall ? rebuilt.catchall(modelInput(catchall)) : rebuilt;
}

function rebuildArray(array: z.ZodArray): z.ZodType {
  const element = modelInput(array.element as z.ZodType);

  return element === array.element
    ? array
    : z.array(element).check(...((array._zod.def.checks ?? []) as z.core.$ZodCheck<unknown[]>[]));
}

function containsBigint(schema: z.ZodType): boolean {
  const def = schema._zod.def;

  switch (def.type) {
    case 'bigint':
      return true;
    case 'object':
      return Object.values((schema as z.ZodObject).shape).some((value) =>
        containsBigint(value as z.ZodType)
      );
    case 'optional':
    case 'nullable':
    case 'default':
      return containsBigint((schema as z.ZodOptional).unwrap() as z.ZodType);
    case 'array':
      return containsBigint((schema as z.ZodArray).element as z.ZodType);
    case 'union':
      return (schema as z.ZodUnion).options.some((option) => containsBigint(option as z.ZodType));
    case 'pipe':
      return containsBigint((schema as z.ZodPipe).in as z.ZodType);
    default:
      return false;
  }
}

/**
 * The schema a model writes: identifiers and other integers outside JSON numbers are decimal
 * strings, decoded to the exact value the original schema validates.
 */
export function modelInput<T>(schema: z.ZodType<T>): z.ZodType<T> {
  const cached = converted.get(schema);

  if (cached) return cached as z.ZodType<T>;

  const result = containsBigint(schema) ? rebuild(schema) : schema;

  converted.set(schema, result);

  return result as z.ZodType<T>;
}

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
