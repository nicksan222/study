import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

const metadata = z.object({ rev: z.string() });

const listing = z.object({
  entries: z.array(z.object({ '.tag': z.string(), name: z.string() })),
  cursor: z.string(),
  has_more: z.boolean()
});

/** Dropbox's token, account and app-folder file endpoints, on one host for both API origins. */
export const dropbox = defineStub({
  routes: {
    token: {
      method: 'POST',
      path: '/oauth2/token',
      response: z.object({
        access_token: z.string(),
        refresh_token: z.string().optional(),
        expires_in: z.number().optional()
      }),
      error: z.object({ error: z.string() })
    },
    account: {
      method: 'POST',
      path: '/2/users/get_current_account',
      response: z.object({ email: z.string(), name: z.object({ display_name: z.string() }) })
    },
    download: {
      method: 'POST',
      path: '/2/files/download',
      response: z.string(),
      // Downloads answer raw bytes, with failures as JSON: tests reply with a `Response`.
      contentType: 'application/octet-stream'
    },
    upload: {
      method: 'POST',
      path: '/2/files/upload',
      response: metadata,
      error: z.object({ error_summary: z.string() })
    },
    list: {
      method: 'POST',
      path: '/2/files/list_folder',
      request: z.object({ path: z.string() }),
      response: listing,
      error: z.object({ error_summary: z.string() })
    },
    listContinue: {
      method: 'POST',
      path: '/2/files/list_folder/continue',
      request: z.object({ cursor: z.string() }),
      response: listing
    }
  }
});
