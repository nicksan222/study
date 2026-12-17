import { z } from 'zod';

import { versionIdSchema } from '#api/ids';
import { conversionStrategyIdSchema } from '#sources/api';

export const messageConversionSchema = z.object({
  strategyId: conversionStrategyIdSchema,
  baseVersionId: versionIdSchema
});

export type MessageConversion = z.infer<typeof messageConversionSchema>;
