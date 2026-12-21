import { defineStub } from '@study/server/testing/support';
import { z } from 'zod';

import { dropbox } from './dropbox.stub.ts';

const file = z.object({
  id: z.string(),
  name: z.string(),
  createdTime: z.string(),
  appProperties: z.record(z.string(), z.string())
});

const driveError = z.object({
  error: z.object({
    code: z.number(),
    message: z.string(),
    errors: z.array(z.object({ domain: z.string(), reason: z.string(), message: z.string() }))
  })
});

/** Google's token endpoint and the Drive v3 account, file and upload endpoints, on one host. */
export const googleDrive = defineStub({
  routes: {
    // Google answers a token request as Dropbox does: both follow RFC 6749.
    token: { ...dropbox.routes.token, path: '/token' },
    about: {
      method: 'GET',
      path: '/drive/v3/about',
      response: z.object({
        user: z.object({ emailAddress: z.string().optional(), displayName: z.string() })
      }),
      error: driveError
    },
    // Declared before `download`, whose path also matches it.
    generateIds: {
      method: 'GET',
      path: '/drive/v3/files/generateIds',
      response: z.object({ ids: z.array(z.string()), space: z.string(), kind: z.string() }),
      error: driveError
    },
    list: {
      method: 'GET',
      path: '/drive/v3/files',
      response: z.object({ nextPageToken: z.string().optional(), files: z.array(file.partial()) }),
      error: driveError
    },
    download: {
      method: 'GET',
      path: '/drive/v3/files/:id',
      response: z.string(),
      // Downloads answer raw bytes: tests reply with a `Response`.
      contentType: 'application/octet-stream'
    },
    remove: {
      method: 'DELETE',
      path: '/drive/v3/files/:id',
      response: z.string(),
      contentType: 'text/plain'
    },
    // Multipart and resumable uploads share the path; `uploadType` tells them apart.
    upload: {
      method: 'POST',
      path: '/upload/drive/v3/files',
      response: z.object({ id: z.string() }),
      error: driveError
    },
    chunk: {
      method: 'PUT',
      path: '/upload/drive/v3/files',
      response: z.object({ id: z.string() }),
      error: driveError
    }
  }
});
