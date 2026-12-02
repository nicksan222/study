import { materialIdSchema, materialVersionIdSchema } from '@study/contracts';

import { decimalId } from '#client/lib/navigation/route-contract.ts';

function routeId<S extends typeof materialIdSchema | typeof materialVersionIdSchema>(
  schema: S,
  value: string
): S['Type'] {
  if (!decimalId(value)) throw new Error('Invalid route identity');

  return schema.make(BigInt(value));
}

export const materialId = (value: string) => routeId(materialIdSchema, value);

export const versionId = (value: string) => routeId(materialVersionIdSchema, value);
