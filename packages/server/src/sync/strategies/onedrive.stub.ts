import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

import { dropbox } from './dropbox.stub.ts';

const item = z.object({ name: z.string(), eTag: z.string() });

const graphError = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

/**
 * Microsoft's token endpoint and the Graph account and app-folder endpoints, with the
 * pre-authenticated download and upload session addresses Graph hands out, on one host.
 */
export const onedrive = defineStub({
  routes: {
    // Microsoft answers a token request as Dropbox does: both follow RFC 6749.
    token: { ...dropbox.routes.token, path: '/common/oauth2/v2.0/token' },
    account: {
      method: 'GET',
      path: '/v1.0/me',
      response: z.object({
        mail: z.string().nullable(),
        userPrincipalName: z.string(),
        displayName: z.string()
      }),
      error: graphError
    },
    // Declared before `item`, whose path also matches a folder's children.
    children: {
      method: 'GET',
      path: '/v1.0/me/drive/special/*/children',
      response: z.object({
        value: z.array(z.object({ name: z.string(), file: z.object({}).optional() })),
        '@odata.nextLink': z.string().optional()
      }),
      error: graphError
    },
    item: {
      method: 'GET',
      path: '/v1.0/me/drive/special/*',
      response: item.extend({ '@microsoft.graph.downloadUrl': z.string() }),
      error: graphError
    },
    upload: {
      method: 'PUT',
      path: '/v1.0/me/drive/special/*/content',
      response: item,
      error: graphError
    },
    createSession: {
      method: 'POST',
      path: '/v1.0/me/drive/special/*/createUploadSession',
      request: z.object({
        item: z.object({ '@microsoft.graph.conflictBehavior': z.enum(['fail', 'replace']) })
      }),
      response: z.object({ uploadUrl: z.string(), expirationDateTime: z.string() }),
      error: graphError
    },
    fragment: {
      method: 'PUT',
      path: '/upload/:session',
      response: z.union([item, z.object({ nextExpectedRanges: z.array(z.string()) })]),
      error: graphError
    },
    cancelSession: {
      method: 'DELETE',
      path: '/upload/:session',
      response: z.string(),
      contentType: 'text/plain'
    },
    download: {
      method: 'GET',
      path: '/download/:file',
      response: z.string(),
      // Downloads answer raw bytes: tests reply with a `Response`.
      contentType: 'application/octet-stream'
    }
  }
});
