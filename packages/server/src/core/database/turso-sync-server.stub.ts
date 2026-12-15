import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

/** A Turso Sync endpoint; specs script its batch replies, including malformed ones. */
export const tursoSyncServer = defineStub({
  routes: {
    batch: { method: 'POST', path: '/*', response: z.string(), contentType: 'text/plain' }
  }
});
