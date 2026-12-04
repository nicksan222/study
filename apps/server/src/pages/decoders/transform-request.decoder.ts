import { storedTransformRequestSchema, transformReportSchema } from '@study/contracts';
import type { StoredTransformRequest, TransformReport } from '@study/contracts';
import type { z } from 'zod';

/**
 * JSON storage for schema-described page values. Bigints are written as decimal strings and
 * restored only where the schema declares a bigint, so ordinary numeric strings stay strings.
 */

interface Definition {
  readonly type: string;
  readonly shape?: Record<string, z.ZodType>;
  readonly innerType?: z.ZodType;
  readonly element?: z.ZodType;
  readonly valueType?: z.ZodType;
  readonly in?: z.ZodType;
  readonly options?: readonly z.ZodType[];
  readonly getter?: () => z.ZodType;
}

const definitionOf = (schema: z.ZodType): Definition => schema._zod.def as Definition;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function revive(schema: z.ZodType, value: unknown): unknown {
  const definition = definitionOf(schema);

  switch (definition.type) {
    case 'bigint':
      return typeof value === 'string' && /^-?\d+$/.test(value) ? BigInt(value) : value;
    case 'optional':
    case 'nullable':
    case 'default':
    case 'readonly':
      return value === undefined || value === null ? value : revive(definition.innerType!, value);
    case 'pipe':
      return revive(definition.in!, value);
    case 'lazy':
      return revive(definition.getter!(), value);
    case 'array':
      return Array.isArray(value) ? value.map((item) => revive(definition.element!, item)) : value;
    case 'record':
      return isRecord(value)
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, revive(definition.valueType!, item)])
          )
        : value;
    case 'object':
      return isRecord(value)
        ? Object.fromEntries(
            Object.entries(value).map(([key, item]) => [
              key,
              definition.shape![key] ? revive(definition.shape![key], item) : item
            ])
          )
        : value;
    case 'union':
      for (const option of definition.options!) {
        const candidate = revive(option, value);

        if (option.safeParse(candidate).success) return candidate;
      }

      return value;
    default:
      return value;
  }
}

/** `JSON.stringify` with bigints as decimal strings. */
export function encodeStored(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) =>
    typeof item === 'bigint' ? item.toString() : item
  );
}

/** Parses stored JSON and validates it against `schema`, restoring its bigints. */
export function decodeStored<S extends z.ZodType>(schema: S, text: string): z.infer<S> {
  return schema.parse(revive(schema, JSON.parse(text)));
}

export function decodeTransformRequest(text: string): StoredTransformRequest {
  return decodeStored(storedTransformRequestSchema, text);
}

export function encodeTransformRequest(value: StoredTransformRequest): string {
  return encodeStored(storedTransformRequestSchema.parse(value));
}

export function decodeTransformReport(text: string): TransformReport {
  return decodeStored(transformReportSchema, text);
}

export function encodeTransformReport(value: TransformReport): string {
  return encodeStored(transformReportSchema.parse(value));
}
