import { z } from 'zod';

import { mutation, query } from '../../api/protocol.ts';
import { connectSyncSchema } from './dto/connect-sync.dto.ts';
import { syncConnectionSchema, syncStatusSchema } from './entities/sync-status.entity.ts';

const writes = { changes: ['settings'] } as const;

export const syncContract = {
  /** The last exchange is kept in memory, so the status refreshes outside the change stream. */
  status: query(z.object({}), syncStatusSchema, {
    dependencies: ['settings'],
    refresh: 'external'
  }),
  connect: mutation(connectSyncSchema, syncConnectionSchema, writes),
  disconnect: mutation(z.object({}), z.void(), writes)
};
