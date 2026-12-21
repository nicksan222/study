import { expect, test } from 'vite-plus/test';

import type { Fetch } from '#core/http';

import { TokenSession } from '../support/oauth-client.ts';
import type { TokenSessionOptions } from '../support/oauth-client.ts';
import type { SyncTokens } from '../sync-state.repository.schema.ts';
import { OneDriveSyncProvider, SIMPLE_UPLOAD_LIMIT, UPLOAD_FRAGMENT } from './onedrive.strategy.ts';
import { onedrive } from './onedrive.stub.ts';

/** Page size of the stub's listings, small enough that one folder spans several pages. */
const PAGE = 2;

const provider = new OneDriveSyncProvider();

const notFound = { status: 404, error: { error: { code: 'itemNotFound', message: 'gone' } } };

const exists = { status: 409, error: { error: { code: 'nameAlreadyExists', message: 'exists' } } };

/** The app-folder path a Graph address names, as `approot:/<path>:/<action>`. */
function drivePath(path: string): string {
  const [, address = ''] = /approot:\/(.*?)(?::\/[A-Za-z]+)?$/.exec(path) ?? [];

  return decodeURIComponent(address);
}

/** A OneDrive app folder held in memory behind the stub's Graph endpoints. */
function appFolder() {
  const files = new Map<string, { bytes: Uint8Array; eTag: string }>();
  const sessions = new Map<string, { path: string; fail: boolean; parts: Uint8Array[] }>();
  let revisions = 0;
  const store = (path: string, bytes: Uint8Array) => {
    const eTag = `"{${path}},${++revisions}"`;

    files.set(path, { bytes, eTag });

    return { body: { name: path.split('/').at(-1) ?? path, eTag }, status: 201 };
  };
  /** Graph's answer to a write's preconditions, or `undefined` when it may go ahead. */
  const refused = (path: string, headers: Headers, fail: boolean) => {
    const stored = files.get(path);
    const ifMatch = headers.get('If-Match');

    if ((ifMatch !== null && stored?.eTag !== ifMatch) || (headers.has('If-None-Match') && stored))
      return { status: 412, error: { error: { code: 'resourceModified', message: 'moved' } } };

    if (fail && stored) return exists;

    return undefined;
  };
  const server = onedrive
    .start()
    .always('item', ({ path }) => {
      const name = drivePath(path);

      if (!files.has(name)) return notFound;

      return {
        body: {
          name,
          eTag: files.get(name)!.eTag,
          '@microsoft.graph.downloadUrl': `https://files.1drv.test/download/${encodeURIComponent(name)}`
        }
      };
    })
    .always('download', ({ params }) => {
      const file = files.get(decodeURIComponent(params.file));

      return file ? new Response(file.bytes.slice()) : new Response(null, { status: 404 });
    })
    .always('upload', ({ path, headers, bytes, search }) => {
      const name = drivePath(path);

      return (
        refused(name, headers, search.get('@microsoft.graph.conflictBehavior') === 'fail') ??
        store(name, bytes)
      );
    })
    .always('createSession', ({ path, headers, body }) => {
      const name = drivePath(path);
      const fail = body.item['@microsoft.graph.conflictBehavior'] === 'fail';
      const refusal = refused(name, headers, fail);

      if (refusal) return refusal;

      const id = String(sessions.size + 1);

      sessions.set(id, { path: name, fail, parts: [] });

      return {
        body: {
          uploadUrl: `https://upload.1drv.test/upload/${id}`,
          expirationDateTime: '2030-01-01T00:00:00Z'
        }
      };
    })
    .always('fragment', ({ params, headers, bytes }) => {
      const session = sessions.get(params.session)!;
      const [, , end = '0', total = '0'] =
        /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('Content-Range') ?? '') ?? [];

      session.parts.push(bytes);

      if (Number(end) + 1 < Number(total))
        return { status: 202, body: { nextExpectedRanges: [`${Number(end) + 1}-`] } };

      // `conflictBehavior` is applied again when the session commits.
      if (session.fail && files.has(session.path)) return exists;

      return store(session.path, new Uint8Array(Buffer.concat(session.parts)));
    })
    .always('cancelSession', { status: 204, body: '' })
    .always('children', ({ path, search }) => {
      const folder = path.endsWith('approot/children') ? '' : drivePath(path);
      const prefix = folder === '' ? '' : `${folder}/`;
      const entries = [...files.keys()]
        .filter((name) => name.startsWith(prefix))
        .map((name) => name.slice(prefix.length).split('/')[0]!)
        .filter((name, index, all) => all.indexOf(name) === index)
        .sort();

      if (folder !== '' && entries.length === 0) return notFound;

      const offset = Number(search.get('$skiptoken') ?? 0);
      const next = offset + PAGE;
      const nextLink = new URL(`https://graph.microsoft.com${path}`);

      nextLink.searchParams.set('$skiptoken', String(next));

      return {
        body: {
          value: entries
            .slice(offset, next)
            .map((name) => (files.has(prefix + name) ? { name, file: {} } : { name })),
          ...(next < entries.length ? { '@odata.nextLink': nextLink.href } : {})
        }
      };
    });

  return { server, files, remote: provider.remote(routed(server, 'token'), routed(server)) };
}

/** Sends every Microsoft origin to the stub, optionally signed as a token session would. */
function routed(server: { readonly url: URL }, token?: string): Fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);

    if (token) headers.set('Authorization', `Bearer ${token}`);

    return fetch(new URL(url.pathname + url.search, server.url), { ...init, headers });
  };
}

/** The app folder through a token session, as a sync reaches it. */
function signedIn(
  server: { readonly url: URL },
  tokens: SyncTokens,
  options: Pick<TokenSessionOptions, 'now'> & Partial<TokenSessionOptions>
) {
  const session = new TokenSession(tokens, {
    request: routed(server),
    oauth: provider.oauth,
    clientId: 'client-id',
    save: async () => {},
    ...options
  });

  return provider.remote(session.fetch, session.unsigned);
}

test('reads, writes and conditionally replaces files in the app folder', async () => {
  const { server, remote } = appFolder();

  await using stub = server;

  await expect(remote.get('head')).resolves.toBeUndefined();
  const first = await remote.put('head', new Uint8Array([1]), 'absent');
  const stored = await remote.get('head');

  expect([...(stored?.bytes ?? [])]).toStrictEqual([1]);
  expect(stored?.version).toBe(first);
  await expect(remote.put('head', new Uint8Array([2]), 'absent')).rejects.toMatchObject({
    reason: 'sync.conflict'
  });
  const second = await remote.put('head', new Uint8Array([3]), first);

  await expect(remote.put('head', new Uint8Array([4]), first)).rejects.toMatchObject({
    reason: 'sync.conflict'
  });
  await expect(remote.get('head')).resolves.toMatchObject({ version: second });
  await expect(remote.put('head', new Uint8Array([5]))).resolves.not.toBe(second);

  const uploads = stub.requests('upload');

  expect(uploads.map(({ path }) => path)).toContain(
    '/v1.0/me/drive/special/approot:/head:/content'
  );
  expect(uploads[0]?.headers.get('If-None-Match')).toBe('*');
  expect(uploads[0]?.search.get('@microsoft.graph.conflictBehavior')).toBe('fail');
  expect(uploads[2]?.headers.get('If-Match')).toBe(first);
  expect(uploads.at(-1)?.headers.has('If-Match')).toBe(false);
  // The pre-authenticated download address never receives the account's token.
  expect(
    stub.requests('download').map(({ headers }) => headers.get('Authorization'))
  ).toStrictEqual([null, null]);
});

test('uploads a file past the simple upload limit through a session, fragment by fragment', async () => {
  const { server, files, remote } = appFolder();

  await using stub = server;
  const manifest = new Uint8Array(UPLOAD_FRAGMENT + 1).map((_, index) => index % 251);

  expect(manifest.length).toBeGreaterThan(SIMPLE_UPLOAD_LIMIT);
  const version = await remote.put('manifests/large', manifest, 'absent');

  const stored = files.get('manifests/large');

  expect(stored?.eTag).toBe(version);
  // Compared as one buffer: an element-wise comparison of 10 MiB takes over a minute.
  expect(Buffer.compare(stored?.bytes ?? new Uint8Array(), manifest)).toBe(0);
  expect(stub.requests('upload')).toStrictEqual([]);
  expect(stub.requests('createSession')[0]).toMatchObject({
    path: '/v1.0/me/drive/special/approot:/manifests/large:/createUploadSession',
    body: { item: { '@microsoft.graph.conflictBehavior': 'fail' } }
  });
  expect(
    stub
      .requests('fragment')
      .map(({ headers }) => [headers.get('Content-Range'), headers.get('Authorization')])
  ).toStrictEqual([
    [`bytes 0-${UPLOAD_FRAGMENT - 1}/${manifest.length}`, null],
    [`bytes ${UPLOAD_FRAGMENT}-${UPLOAD_FRAGMENT}/${manifest.length}`, null]
  ]);

  // The session honours the same preconditions as a simple upload.
  await expect(remote.put('manifests/large', manifest, 'absent')).rejects.toMatchObject({
    reason: 'sync.conflict'
  });
  await expect(remote.put('manifests/large', manifest, '"{stale},0"')).rejects.toMatchObject({
    reason: 'sync.conflict'
  });
  expect(stub.requests('createSession').at(-1)?.headers.get('If-Match')).toBe('"{stale},0"');
  await expect(remote.put('manifests/large', manifest, version)).resolves.not.toBe(version);
});

test('an item created while an upload session runs conflicts when the session commits', async () => {
  const { server, files, remote } = appFolder();

  await using stub = server;

  stub.once('fragment', () => {
    files.set('head', { bytes: new Uint8Array(), eTag: '"{other},1"' });

    return { status: 202, body: { nextExpectedRanges: [`${UPLOAD_FRAGMENT}-`] } };
  });

  await expect(
    remote.put('head', new Uint8Array(UPLOAD_FRAGMENT + 1), 'absent')
  ).rejects.toMatchObject({ reason: 'sync.conflict' });
});

test('uploads up to the simple upload limit in one request and one byte more in a session', async () => {
  const { server, files, remote } = appFolder();

  await using stub = server;
  const limit = new Uint8Array(SIMPLE_UPLOAD_LIMIT).fill(1);
  const over = new Uint8Array(SIMPLE_UPLOAD_LIMIT + 1).fill(2);

  await remote.put('empty', new Uint8Array(), 'absent');
  await remote.put('limit', limit, 'absent');
  expect(stub.requests('upload').map(({ bytes }) => bytes.length)).toStrictEqual([
    0,
    SIMPLE_UPLOAD_LIMIT
  ]);
  expect(stub.requests('createSession')).toStrictEqual([]);

  const version = await remote.put('over', over, 'absent');

  expect(stub.requests('upload')).toHaveLength(2);
  expect(stub.requests('fragment').map(({ headers }) => headers.get('Content-Range'))).toEqual([
    `bytes 0-${SIMPLE_UPLOAD_LIMIT}/${SIMPLE_UPLOAD_LIMIT + 1}`
  ]);
  expect(files.get('over')?.eTag).toBe(version);
  expect(Buffer.compare(files.get('over')?.bytes ?? new Uint8Array(), over)).toBe(0);
  await expect(remote.get('empty')).resolves.toMatchObject({ bytes: new Uint8Array() });
});

test('addresses names with reserved URL characters segment by segment', async () => {
  const { server, remote } = appFolder();

  await using stub = server;
  const name = 'notes/50% off #1?.txt';

  const version = await remote.put(name, new Uint8Array([7]), 'absent');

  expect(stub.requests('upload')[0]?.path).toBe(
    '/v1.0/me/drive/special/approot:/notes/50%25%20off%20%231%3F.txt:/content'
  );
  await expect(remote.get(name)).resolves.toMatchObject({ bytes: new Uint8Array([7]), version });
  await expect(remote.list('notes/50%')).resolves.toStrictEqual([name]);
});

test('cancels the upload session when Graph refuses a fragment', async () => {
  const { server, remote } = appFolder();

  await using stub = server;

  stub.once('fragment', {
    status: 503,
    error: { error: { code: 'serviceNotAvailable', message: 'busy' } }
  });

  await expect(
    remote.put('manifests/large', new Uint8Array(SIMPLE_UPLOAD_LIMIT + 1))
  ).rejects.toMatchObject({ kind: 'transient', reason: 'sync.provider_failed' });
  expect(stub.requests('cancelSession').map(({ path }) => path)).toStrictEqual(['/upload/1']);
});

test('lists a folder across pages and treats a folder never written as empty', async () => {
  const { server, remote } = appFolder();

  await using stub = server;

  await expect(remote.list('chunks/')).resolves.toStrictEqual([]);

  for (const name of ['a1', 'a2', 'b1', 'a3', 'a4'])
    await remote.put(`chunks/${name}`, new Uint8Array());

  await remote.put('head', new Uint8Array());

  await expect(remote.list('chunks/')).resolves.toStrictEqual([
    'chunks/a1',
    'chunks/a2',
    'chunks/a3',
    'chunks/a4',
    'chunks/b1'
  ]);
  await expect(remote.list('chunks/a')).resolves.toHaveLength(4);
  // The root's `chunks` folder is no file.
  await expect(remote.list('')).resolves.toStrictEqual(['head']);
  expect(stub.requests('children').map(({ search }) => search.get('$skiptoken'))).toContain('4');
  expect(stub.requests('children').at(1)?.path).toBe(
    '/v1.0/me/drive/special/approot:/chunks:/children'
  );
});

test('names the account by its mail, else its sign-in name', async () => {
  const { server } = appFolder();

  await using stub = server;

  stub.once(
    'account',
    { body: { mail: 'ada@example.com', userPrincipalName: 'ada@live.com', displayName: 'Ada' } },
    { body: { mail: null, userPrincipalName: 'ada@live.com', displayName: 'Ada' } }
  );

  await expect(provider.account(routed(stub, 'token'))).resolves.toBe('ada@example.com');
  await expect(provider.account(routed(stub, 'token'))).resolves.toBe('ada@live.com');
  expect(stub.requests('account')[0]?.headers.get('Authorization')).toBe('Bearer token');
});

test('maps Graph failures to provider failures and keeps its Retry-After', async () => {
  const { server, remote } = appFolder();

  await using stub = server;
  const throttled = (status: number) =>
    Response.json(
      { error: { code: 'activityLimitReached', message: 'slow down' } },
      { status, headers: { 'Retry-After': '7' } }
    );

  stub.once('account', throttled(429));
  stub.once('item', throttled(503));
  // Only a 429 or a server failure says when to retry; a refusal is final.
  stub.once('children', throttled(403));
  stub.once('upload', { status: 500, error: { error: { code: 'generalException', message: '' } } });

  await expect(provider.account(routed(stub, 'token'))).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 7_000,
    reason: 'sync.provider_failed'
  });
  await expect(remote.get('head')).rejects.toMatchObject({
    kind: 'transient',
    retryAfterMs: 7_000
  });
  await expect(remote.list('chunks/')).rejects.toMatchObject({
    kind: 'internal',
    retryAfterMs: null
  });
  await expect(remote.put('head', new Uint8Array())).rejects.toMatchObject({
    kind: 'transient',
    retryAfterMs: null
  });
});

test('cancelling the sync also cancels requests to the pre-authenticated addresses', async () => {
  const { server, files } = appFolder();

  await using stub = server;
  const cancel = new AbortController();
  const remote = signedIn(
    stub,
    { accessToken: 'token', refreshToken: 'refresh', expiresAt: 3_600_000 },
    { now: () => 0, signal: cancel.signal }
  );

  files.set('head', { bytes: new Uint8Array([9]), eTag: '"{head},1"' });
  stub.once('download', () => {
    cancel.abort();

    return new Response(new Uint8Array([9]));
  });

  await expect(remote.get('head')).rejects.toMatchObject({ name: 'AbortError' });
});

test('signs in with Microsoft as a public client and refreshes without a secret', async () => {
  const { server, files } = appFolder();

  await using stub = server;
  const saved: SyncTokens[] = [];

  files.set('head', { bytes: new Uint8Array([9]), eTag: '"{head},1"' });
  stub.once('token', { body: { access_token: 'fresh', refresh_token: 'next', expires_in: 3_600 } });
  const remote = signedIn(
    stub,
    { accessToken: 'stale', refreshToken: 'refresh', expiresAt: 0 },
    {
      now: () => 1_000,
      save: async (tokens) => {
        saved.push(tokens);
      }
    }
  );

  await expect(remote.get('head')).resolves.toMatchObject({ version: '"{head},1"' });
  expect(saved).toStrictEqual([
    { accessToken: 'fresh', refreshToken: 'next', expiresAt: 1_000 + 3_600_000 }
  ]);
  expect(Object.fromEntries(new URLSearchParams(stub.requests('token')[0]?.text))).toStrictEqual({
    grant_type: 'refresh_token',
    refresh_token: 'refresh',
    client_id: 'client-id'
  });
  expect(stub.requests('token')[0]?.headers.has('Origin')).toBe(false);
});
