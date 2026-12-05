import { z } from 'zod';

import { versionIdSchema } from '../../ids.ts';
import { conversionStrategyIdSchema } from '../../sources/entities/conversion-strategy.entity.ts';

export const messageConversionSchema = z.object({
  strategyId: conversionStrategyIdSchema,
  baseVersionId: versionIdSchema
});
