import { z } from 'zod';

import {
  historyOperationIdSchema,
  historyScopeSchema,
  historyVersionIdsSchema
} from '../entities/material-history.entity.ts';

export const historyOperationKeySchema = z.object({ operationId: historyOperationIdSchema });

export const requestHistoryPruneSchema = z.object({
  ...historyScopeSchema.shape,
  ...historyOperationKeySchema.shape,
  token: z.string().length(64),
  candidateIds: historyVersionIdsSchema
});

export type RequestHistoryPrune = z.infer<typeof requestHistoryPruneSchema>;
