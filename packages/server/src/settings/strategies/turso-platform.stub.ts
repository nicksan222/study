import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

const failure = z.object({ error: z.string() });

// Wire fields stay loose so specs can send the untrusted values the strategy must reject.
const database = z.object({
  Name: z.string().optional(),
  Hostname: z.string().optional(),
  DbId: z.string().optional(),
  group: z.string().optional(),
  database_type: z.string().optional()
});

/** The slice of the Turso Platform API that database provisioning calls. */
export const tursoPlatform = defineStub({
  routes: {
    organizations: {
      method: 'GET',
      path: '/v1/organizations',
      response: z.object({ organizations: z.array(z.object({ slug: z.string() })) })
    },
    lookup: {
      method: 'GET',
      path: '/v1/organizations/:org/databases/:name',
      response: z.object({ database }),
      error: failure
    },
    create: {
      method: 'POST',
      path: '/v1/organizations/:org/databases',
      request: z.object({ name: z.string(), group: z.string(), use_tursodb: z.boolean() }),
      response: z.object({ database }),
      error: failure
    },
    token: {
      method: 'POST',
      path: '/v1/organizations/:org/databases/:name/auth/tokens',
      response: z.object({ jwt: z.string().optional() }),
      error: failure
    }
  }
});
