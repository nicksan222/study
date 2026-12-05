import type { AnySchema } from '@orpc/contract';
import { JsonSchemaCoercer, JsonSchemaXNativeType } from '@orpc/json-schema';
import type { JSONSchema } from '@orpc/openapi';
import { ZodToJsonSchemaConverter } from '@orpc/zod/zod4';
import { z } from 'zod';

import { StudyError } from '../../api/errors.ts';
import { binaryBytesSchema } from '../../api/wire.ts';

const binarySchemas = z.registry<{ binary: true }>().add(binaryBytesSchema, { binary: true });

const base64 = z.base64();

const byteFormat = 'byte';

export const openApiConverter = new ZodToJsonSchemaConverter({
  // Reply snapshots can nest inline marks inside a source document's table cell.
  maxStructureDepth: 18,
  interceptors: [
    ({ schema, options, next }) => {
      if (binarySchemas.get(schema))
        return [true, { type: 'string', format: byteFormat, contentEncoding: 'base64' }];

      // A void output is an empty HTTP body, without an optional JSON schema.
      if (options.strategy === 'output' && schema._zod.def.type === 'void')
        return [true, { not: {} }];

      return next();
    }
  ]
});

const coercer = new JsonSchemaCoercer();

const inputShapes = new WeakMap<AnySchema, JSONSchema>();

/** Applies wire conversions before native validation, requiring decimal strings for bigint fields. */
export function decodeOpenApiInput(schema: AnySchema | undefined, input: unknown): unknown {
  if (!schema || !openApiConverter.condition(schema)) return input;

  let shape = inputShapes.get(schema);

  if (shape === undefined) {
    [, shape] = openApiConverter.convert(schema, { strategy: 'input' });
    inputShapes.set(schema, shape);
  }

  return coercer.coerce(shape, decodeValues(shape, input));
}

function decodeValues(schema: JSONSchema, input: unknown): unknown {
  if (typeof schema !== 'object') return input;

  if (
    typeof input === 'number' &&
    'x-native-type' in schema &&
    schema['x-native-type'] === JsonSchemaXNativeType.BigInt
  )
    throw new StudyError('invalid_input', 'Bigint fields must be decimal strings');

  if (schema.format === byteFormat && typeof input === 'string' && base64.safeParse(input).success)
    return Uint8Array.fromBase64(input);

  const { allOf = [], anyOf = [], oneOf = [], items, properties } = schema;
  const decoded = [...allOf, ...anyOf, ...oneOf]
    .filter((branch) => matchesDiscriminator(branch, input))
    .reduce<unknown>((value, branch) => decodeValues(branch, value), input);

  if (items !== undefined && Array.isArray(decoded))
    return decoded.map((item) => decodeValues(items, item));

  return decodeProperties(properties, decoded);
}

function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === 'object' && input !== null && !Array.isArray(input);
}

function decodeProperties(properties: Record<string, JSONSchema> | undefined, input: unknown) {
  if (!properties || !isRecord(input)) return input;

  return Object.fromEntries(
    Object.entries(input).map(([key, value]) => {
      const field = Object.hasOwn(properties, key) ? properties[key] : undefined;

      return [key, field === undefined ? value : decodeValues(field, value)];
    })
  );
}

function matchesDiscriminator(schema: JSONSchema, input: unknown): boolean {
  if (typeof schema !== 'object' || !schema.properties || !isRecord(input)) return true;

  return Object.entries(schema.properties).every(
    ([key, property]) =>
      typeof property !== 'object' ||
      !('const' in property) ||
      !Object.hasOwn(input, key) ||
      input[key] === property.const
  );
}
