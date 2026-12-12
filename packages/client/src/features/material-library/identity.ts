import { materialIdSchema, materialVersionIdSchema } from '@study/server/api';

import { routeId } from '#client/lib/navigation/route-contract.ts';

export const materialId = (value: string) => routeId(materialIdSchema, value);

export const versionId = (value: string) => routeId(materialVersionIdSchema, value);
