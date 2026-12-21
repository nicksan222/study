import { z } from 'zod';

import { allDependencies, mutation, query } from '#api/protocol';

import {
  beginConnectInputSchema,
  cancelConnectInputSchema,
  completeConnectInputSchema,
  syncNowInputSchema,
  syncProviderInputSchema
} from './dto/sync.dto.ts';
import {
  syncConnectAttemptSchema,
  syncOutcomeSchema,
  syncStatusSchema
} from './entities/sync-status.entity.ts';

// Connections live beside the library, not in it, so reads refresh as external state.
const reads = { dependencies: allDependencies, refresh: 'external' } as const;

const external = { changes: 'external' } as const;

export const syncContract = {
  status: query(z.object({}), syncStatusSchema, reads),
  beginConnect: mutation(beginConnectInputSchema, syncConnectAttemptSchema, external),
  completeConnect: mutation(completeConnectInputSchema, syncStatusSchema, external),
  cancelConnect: mutation(cancelConnectInputSchema, z.boolean(), external),
  disconnect: mutation(syncProviderInputSchema, syncStatusSchema, external),
  syncNow: mutation(syncNowInputSchema, syncOutcomeSchema, external)
};
