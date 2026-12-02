import { materialIdSchema, materialVersionIdSchema } from '@study/contracts';
import { Schema } from 'effect';

function routeId<S extends typeof materialIdSchema | typeof materialVersionIdSchema>(
  schema: S,
  value: string
): S['Type'] {
  if (!/^[1-9][0-9]{0,18}$/.test(value)) throw new Error('Invalid route identity');

  return Schema.decodeUnknownSync(schema)(BigInt(value));
}

export const materialId = (value: string) => routeId(materialIdSchema, value);

export const versionId = (value: string) => routeId(materialVersionIdSchema, value);
