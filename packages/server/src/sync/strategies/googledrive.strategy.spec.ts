import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import type { Fetch } from '#core/http';

import { codeGrant, TokenSession } from '../support/oauth-client.ts';
import type { TokenSessionOptions } from '../support/oauth-client.ts';
import type { SyncTokens } from '../sync-state.repository.schema.ts';
import { GoogleDriveSyncProvider, MULTIPART_LIMIT, UPLOAD_CHUNK } from './googledrive.strategy.ts';
import { googleDrive } from './googledrive.stub.ts';

/** How many latest records of a line a write keeps besides the root, as the store declares it. */
const WINDOW = 10;

const provider = new GoogleDriveSyncProvider();

const encoder = new TextEncoder();

const metadataSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  parents: z.tuple([z.literal('appDataFolder')]),
  appProperties: z.record(z.string(), z.string()).optional()
});

type Metadata = z.output<typeof metadataSchema>;

interface StoredFile {
  readonly id: string;
  readonly name: string;
  readonly createdTime: string;
  readonly appProperties?: Record<string, string>;
  readonly bytes: Uint8Array;
}

function driveError(code: number, reason: string) {
  return {
    error: { code, message: reason, errors: [{ domain: 'global', reason, message: reason }] }
  };
}

/** A Drive error as a raw response, so it can carry a `Retry-After`. */
function failed(status: number, reason: string, retryAfter?: string): Response {
  return Response.json(driveError(status, reason), {
    status,
    headers: retryAfter ? { 'Retry-After': retryAfter } : {}
  });
}

/** Where `text` first occurs in `bytes` at or after `from`. */
function find(bytes: Uint8Array, text: string, from = 0): number {
  const pattern = encoder.encode(text);

  for (let index = from; index <= bytes.length - pattern.length; index++)
    if (pattern.every((byte, offset) => bytes[index + offset] === byte)) return index;

  return -1;
}

function concat(first: Uint8Array, second: Uint8Array): Uint8Array {
  const joined = new Uint8Array(first.length + second.length);

  joined.set(first);
  joined.set(second, first.length);

  return joined;
}

/** Compared in one pass: an element-wise `toEqual` of megabytes takes far too long. */
function same(actual: Uint8Array | undefined, expected: Uint8Array): boolean {
  return (
    actual?.length === expected.length && actual.every((byte, index) => byte === expected[index])
  );
}

/** The metadata and media parts of a multipart/related upload. */
function multipartParts(contentType: string, body: Uint8Array) {
  const [, boundary = ''] = /boundary=(.+)$/.exec(contentType) ?? [];
  const delimiter = `\r\n--${boundary}`;
  const metadataStart = find(body, '\r\n\r\n') + 4;
  const metadataEnd = find(body, delimiter, metadataStart);
  const mediaStart = find(body, '\r\n\r\n', metadataEnd) + 4;

  return {
    metadata: metadataSchema.parse(
      JSON.parse(new TextDecoder().decode(body.subarray(metadataStart, metadataEnd)))
    ),
    media: body.slice(mediaStart, body.length - encoder.encode(`${delimiter}--`).length)
  };
}

/** A `files.list` query's string literal after `prefix`, unescaped. */
function literal(query: string, prefix: string): string | undefined {
  const start = query.indexOf(`${prefix}'`);

  if (start < 0) return undefined;

  const [, value] = /^'((?:[^'\\]|\\.)*)'/.exec(query.slice(start + prefix.length)) ?? [];

  return value?.replaceAll(/\\(.)/g, '$1');
}

/** Whether a file answers a query of the forms the store sends. */
function matches(query: string, file: StoredFile): boolean {
  const name = literal(query, 'name = ');
  const start = literal(query, 'name contains ');
  const root = literal(query, "appProperties has { key='root' and value=");

  return (
    (name === undefined || file.name === name) &&
    // Drive matches `name contains` against the start of a name.
    (start === undefined || file.name.startsWith(start)) &&
    (root === undefined || file.appProperties?.root === root)
  );
}

function ordered(files: StoredFile[], orderBy: string | null): StoredFile[] {
  if (!orderBy) return files;

  const ascending = files.toSorted(
    (first, second) =>
      first.createdTime.localeCompare(second.createdTime) || first.id.localeCompare(second.id)
  );

  return orderBy === 'createdTime desc' ? ascending.toReversed() : ascending;
}

/**
 * A Drive app data folder held in memory behind the stub's endpoints. A listing answers at most
 * `pageLimit` files a page, and leaves out the ids in `lagging`, as a listing that has not caught
 * up with them would.
 */
function appData({ pageLimit = Infinity } = {}) {
  const files = new Map<string, StoredFile>();
  const sessions = new Map<string, { metadata: Metadata; data: Uint8Array }>();
  const lagging = new Set<string>();
  /** Every request the store sent, as `METHOD path`. */
  const sent: string[] = [];
  let generated = 0;
  let clock = 0;
  /** Drive's files.create: an id it generated is created once, then it is taken. */
  const create = (
    { parents: _, id = `plain${++generated}`, ...metadata }: Metadata,
    bytes: Uint8Array
  ) => {
    if (files.has(id)) return { status: 409, error: driveError(409, 'fileIdInUse') };

    files.set(id, {
      ...metadata,
      id,
      createdTime: new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString(),
      bytes
    });

    return { body: { id } };
  };
  const server = googleDrive
    .start()
    .always('generateIds', ({ search }) => ({
      body: {
        ids: Array.from({ length: Number(search.get('count') ?? 10) }, () => `id${++generated}`),
        space: search.get('space') ?? 'drive',
        kind: 'drive#generatedIds'
      }
    }))
    .always('list', ({ search }) => {
      const matching = ordered(
        [...files.values()].filter(
          (file) => !lagging.has(file.id) && matches(search.get('q') ?? '', file)
        ),
        search.get('orderBy')
      );
      const offset = Number(search.get('pageToken') ?? 0);
      const next = offset + Math.min(Number(search.get('pageSize') ?? 100), pageLimit);

      return {
        body: {
          files: matching.slice(offset, next).map(({ bytes: _, ...file }) => file),
          ...(next < matching.length ? { nextPageToken: String(next) } : {})
        }
      };
    })
    .always('download', ({ params, search }) => {
      const file = files.get(params.id);

      if (!file) return failed(404, 'notFound');

      return search.get('alt') === 'media'
        ? new Response(file.bytes.slice())
        : Response.json({ id: file.id });
    })
    .always('remove', ({ params }) =>
      files.delete(params.id) ? new Response(null, { status: 204 }) : failed(404, 'notFound')
    )
    .always('upload', ({ search, headers, bytes, text }) => {
      if (search.get('uploadType') === 'multipart') {
        const { metadata, media } = multipartParts(headers.get('Content-Type') ?? '', bytes);

        return create(metadata, media);
      }

      const metadata = metadataSchema.parse(JSON.parse(text));

      if (metadata.id !== undefined && files.has(metadata.id))
        return { status: 409, error: driveError(409, 'fileIdInUse') };

      const id = String(sessions.size + 1);

      sessions.set(id, { metadata, data: new Uint8Array() });

      return new Response(null, {
        headers: {
          Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${id}`
        }
      });
    })
    .always('chunk', ({ search, headers, bytes }) => {
      const session = sessions.get(search.get('upload_id') ?? '')!;
      const [, start = '0', end = '0', total = '0'] =
        /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('Content-Range') ?? '') ?? [];

      session.data = concat(session.data.subarray(0, Number(start)), bytes);

      if (Number(end) + 1 < Number(total))
        return new Response(null, { status: 308, headers: { Range: `bytes=0-${end}` } });

      return create(session.metadata, session.data);
    });
  const device = () => provider.remote(routed(server, 'token', sent));

  return { server, files, sessions, lagging, sent, device, remote: device() };
}

/** Sends every Google origin to the stub, optionally signed as a token session would. */
function routed(server: { readonly url: URL }, token?: string, sent?: string[]): Fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);

    if (token) headers.set('Authorization', `Bearer ${token}`);

    sent?.push(`${init?.method ?? 'GET'} ${url.pathname}`);

    return fetch(new URL(url.pathname + url.search, server.url), { ...init, headers });
  };
}

/** The app data folder through a token session, as a sync reaches it. */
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

  return provider.remote(session.fetch);
}

/** A file another device wrote unconditionally under `name` before anything else. */
function plainFile(name: string, id = 'plain'): StoredFile {
  return { id, name, createdTime: '2025-01-01T00:00:00.000Z', bytes: new Uint8Array([8]) };
}

/** The ids of the records of `name`, oldest first. */
function recordIds(files: Map<string, StoredFile>, name: string): string[] {
  return ordered(
    [...files.values()].filter((file) => file.name === name),
    'createdTime'
  ).map(({ id }) => id);
}

const conflict = { reason: 'sync.conflict' };

const broken = { kind: 'internal', reason: 'sync.invalid_remote' };

test('reads, writes and conditionally replaces objects in the app data folder', async () => {
  const { server, remote } = appData();

  await using stub = server;

  await expect(remote.get('head')).resolves.toBeUndefined();
  const first = await remote.put('head', new Uint8Array([1]), 'absent');

  await expect(remote.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([1]),
    version: first
  });
  await expect(remote.put('head', new Uint8Array([2]), 'absent')).rejects.toMatchObject(conflict);
  const second = await remote.put('head', new Uint8Array([3]), first);

  await expect(remote.put('head', new Uint8Array([4]), first)).rejects.toMatchObject(conflict);
  await expect(remote.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([3]),
    version: second
  });
  expect(remote.relation(first, second)).toBe('follows');
  const plain = await remote.put('manifests/m', new Uint8Array([5]));

  await expect(remote.get('manifests/m')).resolves.toStrictEqual({
    bytes: new Uint8Array([5]),
    version: plain
  });
  expect(stub.requests('generateIds')[0]?.search.get('space')).toBe('appDataFolder');
  expect(
    stub
      .requests('upload')
      .map(({ headers, bytes }) => multipartParts(headers.get('Content-Type') ?? '', bytes))
      .every(({ metadata }) => metadata.parents[0] === 'appDataFolder')
  ).toBe(true);
  expect(
    stub.requests('list').every(({ search }) => search.get('spaces') === 'appDataFolder')
  ).toBe(true);
  expect(stub.unexpected).toStrictEqual([]);
});

test('of two devices writing over the same version, the first wins and the other conflicts', async () => {
  const { server, device, remote } = appData();

  await using _stub = server;
  const base = await remote.put('head', new Uint8Array([1]), 'absent');
  const won = await device().put('head', new Uint8Array([2]), base);

  await expect(remote.put('head', new Uint8Array([3]), base)).rejects.toMatchObject(conflict);
  await expect(remote.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([2]),
    version: won
  });
  // The refused create left no file behind.
  await expect(remote.list('')).resolves.toStrictEqual(['head']);
});

test('a first write the listing does not show yet stands', async () => {
  const { server, files, remote } = appData();

  await using stub = server;

  // The listing after the create has not caught up with it, nor shows any other file.
  stub.once('list', { body: { files: [] } });
  const version = await remote.put('head', new Uint8Array([1]), 'absent');

  expect(files.size).toBe(1);
  await expect(remote.get('head')).resolves.toStrictEqual({ bytes: new Uint8Array([1]), version });
});

test('a lagging read reports an older version that a write after conflicts with', async () => {
  const { server, files, lagging, device } = appData();

  await using _stub = server;
  const writer = device();
  const first = await writer.put('head', new Uint8Array([1]), 'absent');
  const second = await writer.put('head', new Uint8Array([2]), first);

  lagging.add(recordIds(files, 'head').at(-1)!);
  const reader = device();
  const read = await reader.get('head');

  expect(read).toStrictEqual({ bytes: new Uint8Array([1]), version: first });
  await expect(reader.put('head', new Uint8Array([3]), first)).rejects.toMatchObject(conflict);
  // The engine retries rather than take the older version for a change to pull.
  expect(reader.relation(second, first)).toBe('behind');
});

test('a first write that misses an earlier one from another device lands on a line reads stop following', async () => {
  const { server, files, lagging, device } = appData();

  await using _stub = server;
  const rival = await device().put('head', new Uint8Array([1]), 'absent');
  const [rivalRoot] = recordIds(files, 'head');

  lagging.add(rivalRoot!);
  const late = device();
  // The listing does not show the rival's file yet, so this write keeps its own line.
  const own = await late.put('head', new Uint8Array([2]), 'absent');

  lagging.clear();
  const head = await late.get('head');

  expect(head).toStrictEqual({ bytes: new Uint8Array([1]), version: rival });
  // The engine is told the head left the line it agreed on and reports a conflict.
  expect(late.relation(own, rival)).toBe('diverged');
  await expect(late.put('head', new Uint8Array([3]), own)).resolves.toBeDefined();
  // A write on the abandoned line still reads as the earlier root's.
  await expect(late.get('head')).resolves.toMatchObject({ version: rival });
});

test('an unconditional write is one request, and copies of a name read as the earliest', async () => {
  const { server, sent, remote } = appData();

  await using _stub = server;
  const first = await remote.put('chunks/a', new Uint8Array([1]));

  expect(sent).toStrictEqual(['POST /upload/drive/v3/files']);
  await remote.put('chunks/a', new Uint8Array([2]));
  await expect(remote.get('chunks/a')).resolves.toStrictEqual({
    bytes: new Uint8Array([1]),
    version: first
  });
  await expect(remote.list('chunks/')).resolves.toStrictEqual(['chunks/a']);
});

test('reading head costs the same however often it was written, and old records are deleted', async () => {
  const { server, files, sent, device } = appData();

  await using _stub = server;
  let version = await device().put('head', new Uint8Array([0]), 'absent');

  // Each sync reads head and writes after it, as the engine does.
  for (let value = 1; value <= 3 * WINDOW; value++) {
    const store = device();

    expect((await store.get('head'))?.version).toBe(version);
    version = await store.put('head', new Uint8Array([value]), version);
  }

  const store = device();

  sent.length = 0;
  await expect(store.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([3 * WINDOW]),
    version
  });
  expect(sent).toStrictEqual([
    'GET /drive/v3/files',
    'GET /drive/v3/files',
    `GET /drive/v3/files/${recordIds(files, 'head').at(-1)}`
  ]);
  // The root and the latest records remain.
  expect(recordIds(files, 'head')).toHaveLength(WINDOW + 1);
  sent.length = 0;
  await store.put('head', new Uint8Array([0]), version);
  // A batch of ids for this sync's writes, the create, and one deletion.
  expect(sent).toStrictEqual([
    'GET /drive/v3/files/generateIds',
    'POST /upload/drive/v3/files',
    expect.stringMatching(/^DELETE /)
  ]);
});

test('a write stands when deleting old records fails, and a later one deletes the backlog oldest first, a bounded number at a time', async () => {
  const { server, files, sent, device } = appData();

  await using stub = server;
  const writer = device();
  let version = await writer.put('head', new Uint8Array([0]), 'absent');

  // Earlier writes left their old records: every deletion failed.
  stub.always('remove', failed(500, 'backendError'));

  for (let value = 1; value <= 3 * WINDOW; value++)
    version = await device().put('head', new Uint8Array([value]), version);

  expect(recordIds(files, 'head')).toHaveLength(3 * WINDOW + 1);
  stub.always('remove', ({ params }) =>
    files.delete(params.id) ? new Response(null, { status: 204 }) : failed(404, 'notFound')
  );
  const [root, ...records] = recordIds(files, 'head');
  const store = device();

  await store.get('head');
  sent.length = 0;
  version = await store.put('head', new Uint8Array([0]), version);
  // The read listed the latest 2 * WINDOW records, so the write lists the oldest, then deletes
  // as many as it may of those it did not list and those past the window, oldest first.
  const deleted = records.slice(0, WINDOW + 1);

  expect(sent).toStrictEqual([
    'GET /drive/v3/files/generateIds',
    'POST /upload/drive/v3/files',
    'GET /drive/v3/files',
    ...deleted.map((id) => `DELETE /drive/v3/files/${id}`)
  ]);
  expect(recordIds(files, 'head')).toStrictEqual([
    root,
    ...records.slice(WINDOW + 1),
    expect.any(String)
  ]);
  // The next write deletes the rest past the window.
  const next = device();

  await expect(next.get('head')).resolves.toMatchObject({ version });
  await next.put('head', new Uint8Array([1]), version);
  expect(recordIds(files, 'head')).toHaveLength(WINDOW + 1);
});

test('a read whose listing shows an old record deleted but not the write that deleted it', async () => {
  const { server, files, lagging, device } = appData();

  await using _stub = server;
  let version = await device().put('head', new Uint8Array([0]), 'absent');

  for (let value = 1; value <= WINDOW; value++) {
    const store = device();

    await store.get('head');
    version = await store.put('head', new Uint8Array([value]), version);
  }

  const writer = device();

  await writer.get('head');
  const latest = await writer.put('head', new Uint8Array([WINDOW + 1]), version);

  // The oldest record besides the root is gone, and the listing does not show the new one yet.
  expect(recordIds(files, 'head')).toHaveLength(WINDOW + 1);
  lagging.add(recordIds(files, 'head').at(-1)!);

  // The root is listed with the rest, but it is not taken for a second latest record.
  await expect(writer.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([WINDOW]),
    version
  });
  expect(writer.relation(latest, version)).toBe('behind');
});

test('a write after a version whose successor was deleted forks off the line reads keep', async () => {
  const { server, files, device } = appData();

  await using _stub = server;
  const late = device();
  const stalled = await late.put('head', new Uint8Array([0]), 'absent');
  let version = stalled;

  // Other devices write until the record after the late device's version is deleted.
  for (let value = 1; value <= WINDOW + 2; value++) {
    const store = device();

    await store.get('head');
    version = await store.put('head', new Uint8Array([value]), version);
  }

  const [, , , successor] = stalled.split(':');

  expect(files.has(successor!)).toBe(false);
  // Drive lets the deleted id be created again, so the late write lands.
  const own = await late.put('head', new Uint8Array([99]), stalled);
  const reader = device();

  await expect(reader.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([WINDOW + 2]),
    version
  });
  expect(reader.relation(version, version)).toBe('follows');
  await expect(late.get('head')).resolves.toMatchObject({ version });
  // The late device is told its write is off the line, and reports a conflict.
  expect(late.relation(own, version)).toBe('diverged');
  // Writes go on along the line.
  await expect(reader.put('head', new Uint8Array([100]), version)).resolves.toBeDefined();
});

test('a line missing a record reads from its latest, and a remote missing its files is invalid', async () => {
  const { server, files, device } = appData();

  await using stub = server;
  const writer = device();
  const first = await writer.put('head', new Uint8Array([0]), 'absent');
  let version = first;

  for (const value of [1, 2, 3])
    version = await writer.put('head', new Uint8Array([value]), version);

  const [root, , middle] = recordIds(files, 'head');
  const held = files.get(middle!)!;

  // A record in the middle of the line is gone; the stretch before it is still the line's.
  files.delete(middle!);
  const reader = device();

  await expect(reader.get('head')).resolves.toStrictEqual({ bytes: new Uint8Array([3]), version });
  expect(reader.relation(first, version)).toBe('follows');
  files.set(middle!, held);

  // The latest record is listed but its bytes are gone.
  stub.once('download', failed(404, 'notFound'));
  await expect(device().get('head')).rejects.toMatchObject(broken);

  // The record a version reserved is taken, whether by a write or a file since gone.
  stub.once('upload', failed(409, 'fileIdInUse'));
  await expect(device().put('head', new Uint8Array([4]), version)).rejects.toMatchObject(conflict);

  // The root is gone.
  files.delete(root!);
  await expect(device().get('head')).rejects.toMatchObject(broken);
});

test('lists names by prefix across pages and reads a line across a short page', async () => {
  const { server, device } = appData({ pageLimit: 2 });

  await using stub = server;
  const remote = device();

  await expect(remote.list('chunks/')).resolves.toStrictEqual([]);

  for (const name of ['a1', 'a2', 'b1', 'a3']) await remote.put(`chunks/${name}`, new Uint8Array());

  let version = await remote.put('head', new Uint8Array([0]), 'absent');

  for (const value of [1, 2, 3])
    version = await remote.put('head', new Uint8Array([value]), version);

  expect((await remote.list('chunks/')).toSorted()).toStrictEqual([
    'chunks/a1',
    'chunks/a2',
    'chunks/a3',
    'chunks/b1'
  ]);
  await expect(remote.list('chunks/a')).resolves.toHaveLength(3);
  await expect(remote.list('h')).resolves.toStrictEqual(['head']);
  await expect(device().get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([3]),
    version
  });

  const listed = stub.requests('list').map(({ search }) => search);

  expect(listed[0]?.get('q')).toBe(
    "name contains 'chunks/' and 'appDataFolder' in parents and trashed = false"
  );
  expect(listed[0]?.get('pageSize')).toBe('1000');
  expect(listed[0]?.get('fields')).toBe('nextPageToken,files(name)');
  expect(listed.map((search) => search.get('pageToken'))).toContain('2');
});

test('uploads up to the multipart limit in one request and one byte more resumably', async () => {
  const { server, remote } = appData();

  await using stub = server;
  const limit = new Uint8Array(MULTIPART_LIMIT).fill(1);
  const over = new Uint8Array(MULTIPART_LIMIT + 1).fill(2);

  await remote.put('limit', limit, 'absent');
  expect(stub.requests('upload').map(({ search }) => search.get('uploadType'))).toStrictEqual([
    'multipart'
  ]);
  const version = await remote.put('over', over, 'absent');

  expect(stub.requests('upload').map(({ search }) => search.get('uploadType'))).toStrictEqual([
    'multipart',
    'resumable'
  ]);
  expect(stub.requests('upload')[1]?.headers.get('X-Upload-Content-Length')).toBe(
    String(MULTIPART_LIMIT + 1)
  );
  expect(stub.requests('chunk').map(({ headers }) => headers.get('Content-Range'))).toStrictEqual([
    `bytes 0-${MULTIPART_LIMIT}/${MULTIPART_LIMIT + 1}`
  ]);
  const stored = await remote.get('over');

  expect(stored?.version).toBe(version);
  expect(same(stored?.bytes, over)).toBe(true);
  expect(same((await remote.get('limit'))?.bytes, limit)).toBe(true);
});

test('resumes a resumable upload from the bytes Drive says it received', async () => {
  const { server, sessions, remote } = appData();

  await using stub = server;
  const manifest = new Uint8Array(UPLOAD_CHUNK + 1).map((_, index) => index % 251);
  const received = 256 * 1024;

  stub.once('chunk', ({ bytes }) => {
    sessions.get('1')!.data = bytes.slice(0, received);

    return new Response(null, { status: 308, headers: { Range: `bytes=0-${received - 1}` } });
  });
  await remote.put('manifests/large', manifest, 'absent');

  expect(
    stub
      .requests('chunk')
      .map(({ headers }) => [headers.get('Content-Range'), headers.get('Authorization')])
  ).toStrictEqual([
    [`bytes 0-${UPLOAD_CHUNK - 1}/${manifest.length}`, 'Bearer token'],
    [`bytes ${received}-${UPLOAD_CHUNK}/${manifest.length}`, 'Bearer token']
  ]);
  expect(same((await remote.get('manifests/large'))?.bytes, manifest)).toBe(true);
});

test('a resumable write conflicts when another device takes its version during the upload', async () => {
  const { server, files, remote } = appData();

  await using stub = server;
  const base = await remote.put('head', new Uint8Array([1]), 'absent');
  const [root, , , next] = base.split(':');

  stub.once('chunk', () => {
    files.set(next!, {
      id: next!,
      name: 'head',
      createdTime: '2026-06-01T00:00:00.000Z',
      appProperties: { root: root!, seq: '1', next: 'other-next' },
      bytes: new Uint8Array([2])
    });

    return new Response(null, { status: 308, headers: { Range: `bytes=0-${UPLOAD_CHUNK - 1}` } });
  });

  await expect(remote.put('head', new Uint8Array(UPLOAD_CHUNK + 1), base)).rejects.toMatchObject(
    conflict
  );
  await expect(remote.get('head')).resolves.toStrictEqual({
    bytes: new Uint8Array([2]),
    version: `${root}:1:${next}:other-next`
  });
});

test.each([
  'https://uploads.example.com/upload/drive/v3/files?upload_id=1',
  'http://www.googleapis.com/upload/drive/v3/files?upload_id=1'
])('refuses a resumable session at %s without sending it the token', async (location) => {
  const { server, remote } = appData();

  await using stub = server;

  stub.once('upload', new Response(null, { headers: { Location: location } }));

  await expect(
    remote.put('manifests/large', new Uint8Array(MULTIPART_LIMIT + 1))
  ).rejects.toMatchObject({ kind: 'internal', reason: 'sync.provider_failed' });
  expect(stub.requests('chunk')).toStrictEqual([]);
});

test('escapes quotes and backslashes of a name in its query', async () => {
  const { server, remote } = appData();

  await using stub = server;
  const name = "notes/it's a \\ note";
  const version = await remote.put(name, new Uint8Array([7]), 'absent');

  expect(stub.requests('list')[0]?.search.get('q')).toBe(
    "name = 'notes/it\\'s a \\\\ note' and 'appDataFolder' in parents and trashed = false"
  );
  await expect(remote.get(name)).resolves.toStrictEqual({ bytes: new Uint8Array([7]), version });
  await expect(remote.get("notes/it's a")).resolves.toBeUndefined();
  await expect(remote.list("notes/it's")).resolves.toStrictEqual([name]);
});

test('names the account by its email address, else its display name', async () => {
  const { server } = appData();

  await using stub = server;

  stub.once(
    'about',
    { body: { user: { emailAddress: 'ada@example.com', displayName: 'Ada' } } },
    { body: { user: { displayName: 'Ada' } } }
  );

  await expect(provider.account(routed(stub, 'token'))).resolves.toBe('ada@example.com');
  await expect(provider.account(routed(stub, 'token'))).resolves.toBe('Ada');
  expect(stub.requests('about')[0]?.search.get('fields')).toBe('user(emailAddress,displayName)');
  expect(stub.requests('about')[0]?.headers.get('Authorization')).toBe('Bearer token');
});

test('maps Drive failures to provider failures and keeps its Retry-After', async () => {
  const { server, files, remote } = appData();

  await using stub = server;

  files.set('plain', plainFile('head'));
  stub.once('about', failed(429, 'rateLimitExceeded', '7'));
  stub.once(
    'list',
    failed(403, 'userRateLimitExceeded', '7'),
    failed(403, 'rateLimitExceeded'),
    failed(403, 'insufficientPermissions', '7'),
    failed(503, 'backendError', '7')
  );
  stub.once('download', failed(412, 'conditionNotMet'));
  stub.once('generateIds', failed(500, 'internalError'));

  await expect(provider.account(routed(stub, 'token'))).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 7_000,
    reason: 'sync.provider_failed'
  });
  await expect(remote.get('head')).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: 7_000
  });
  await expect(remote.list('chunks/')).rejects.toMatchObject({
    kind: 'rate_limited',
    retryAfterMs: null
  });
  // Any other refusal is final, and says nothing about retrying.
  await expect(remote.list('chunks/')).rejects.toMatchObject({
    kind: 'internal',
    retryAfterMs: null
  });
  await expect(remote.get('head')).rejects.toMatchObject({
    kind: 'transient',
    retryAfterMs: 7_000
  });
  await expect(remote.get('head')).rejects.toMatchObject(conflict);
  await expect(remote.put('manifests/m', new Uint8Array(), 'absent')).rejects.toMatchObject({
    kind: 'transient',
    retryAfterMs: null
  });
});

test('signs in to Google with the installed-app secret and refreshes with it', async () => {
  const { server, files } = appData();

  await using stub = server;
  const redirect = 'http://127.0.0.1:47393/auth/callback';
  const grant = codeGrant(provider.oauth, 'client-id', 'installed-secret');
  const authorize = new URL(grant.authorize({ redirect, state: 'state', challenge: 'challenge' }));

  files.set('plain', plainFile('head'));
  stub.once(
    'token',
    { body: { access_token: 'granted', refresh_token: 'refresh', expires_in: 3_600 } },
    { body: { access_token: 'fresh', expires_in: 3_600 } }
  );
  expect(authorize.origin + authorize.pathname).toBe(
    'https://accounts.google.com/o/oauth2/v2/auth'
  );
  expect(Object.fromEntries(authorize.searchParams)).toMatchObject({
    client_id: 'client-id',
    scope: 'https://www.googleapis.com/auth/drive.appdata',
    access_type: 'offline',
    prompt: 'consent'
  });
  // The secret goes to the token endpoint only, never into the browser.
  expect(authorize.searchParams.has('client_secret')).toBe(false);

  const tokens = await grant.exchange({
    request: routed(stub),
    code: 'code',
    redirect,
    verifier: 'verifier',
    signal: new AbortController().signal,
    now: 0
  });
  const remote = signedIn(
    stub,
    { ...tokens, expiresAt: 0 },
    { now: () => 1_000, clientSecret: 'installed-secret' }
  );

  await expect(remote.get('head')).resolves.toMatchObject({ version: 'plain' });
  expect(
    stub.requests('token').map(({ text }) => Object.fromEntries(new URLSearchParams(text)))
  ).toStrictEqual([
    {
      grant_type: 'authorization_code',
      code: 'code',
      redirect_uri: redirect,
      code_verifier: 'verifier',
      client_id: 'client-id',
      client_secret: 'installed-secret'
    },
    {
      grant_type: 'refresh_token',
      refresh_token: 'refresh',
      client_id: 'client-id',
      client_secret: 'installed-secret'
    }
  ]);
  expect(provider.clientSecretVariable).toBe('STUDY_GOOGLE_CLIENT_SECRET');
});

test('cancelling the sync also cancels the request in flight', async () => {
  const { server, files } = appData();

  await using stub = server;
  const cancel = new AbortController();
  const remote = signedIn(
    stub,
    { accessToken: 'token', refreshToken: 'refresh', expiresAt: 3_600_000 },
    { now: () => 0, signal: cancel.signal }
  );

  files.set('plain', plainFile('head'));
  stub.once('download', () => {
    cancel.abort();

    return new Response(new Uint8Array([9]));
  });

  await expect(remote.get('head')).rejects.toMatchObject({ name: 'AbortError' });
});
