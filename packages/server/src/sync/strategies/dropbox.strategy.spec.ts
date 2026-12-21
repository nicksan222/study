import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import type { Fetch } from '#core/http';

import { TokenSession } from '../support/oauth-client.ts';
import type { SyncTokens } from '../sync-state.repository.schema.ts';
import { DropboxSyncProvider } from './dropbox.strategy.ts';
import { dropbox } from './dropbox.stub.ts';

const argumentSchema = z.object({
  path: z.string(),
  mode: z
    .union([
      z.enum(['add', 'overwrite']),
      z.object({ '.tag': z.literal('update'), update: z.string() })
    ])
    .optional()
});

/** Page size of the stub's listings, small enough that one folder spans several pages. */
const PAGE = 2;

/** A Dropbox app folder held in memory behind the stub's file endpoints. */
function appFolder() {
  const files = new Map<string, { bytes: Uint8Array; rev: string }>();
  let revisions = 0;
  const argument = (headers: Headers) =>
    argumentSchema.parse(JSON.parse(headers.get('Dropbox-API-Arg') ?? 'null'));
  const page = (folder: string, offset: number) => {
    const names = [...files.keys()]
      .filter(
        (path) => path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes('/')
      )
      .map((path) => path.slice(folder.length + 1))
      .sort();
    const next = offset + PAGE;

    return {
      body: {
        entries: names.slice(offset, next).map((name) => ({ '.tag': 'file', name })),
        cursor: `${folder}|${next}`,
        has_more: next < names.length
      }
    };
  };
  const server = dropbox
    .start()
    .always('download', ({ headers }) => {
      const { path } = argument(headers);
      const file = files.get(path);

      if (!file) return Response.json({ error_summary: 'path/not_found/..' }, { status: 409 });

      return new Response(file.bytes.slice(), {
        headers: { 'Dropbox-API-Result': JSON.stringify({ name: path, rev: file.rev }) }
      });
    })
    .always('upload', ({ headers, bytes }) => {
      const { path, mode = 'add' } = argument(headers);
      const stored = files.get(path);
      const conflicted =
        mode === 'add' ? stored !== undefined : mode !== 'overwrite' && stored?.rev !== mode.update;

      if (conflicted) return { status: 409, error: { error_summary: 'path/conflict/file/..' } };

      const rev = `rev${++revisions}`;

      files.set(path, { bytes, rev });

      return { body: { rev } };
    })
    .always('list', ({ body }) =>
      [...files.keys()].some((path) => path.startsWith(`${body.path}/`))
        ? page(body.path, 0)
        : { status: 409, error: { error_summary: 'path/not_found/..' } }
    )
    .always('listContinue', ({ body }) => {
      const [folder = '', offset = '0'] = body.cursor.split('|');

      return page(folder, Number(offset));
    });

  return { server, files };
}

/** Sends Dropbox's two API origins to the stub. */
function routed(server: { readonly url: URL }): Fetch {
  return (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);

    return fetch(new URL(url.pathname + url.search, server.url), init);
  };
}

async function provider(): Promise<DropboxSyncProvider> {
  const module = await Test.createTestingModule({ providers: [DropboxSyncProvider] }).compile();

  return module.get(DropboxSyncProvider);
}

test('reads, writes and conditionally replaces files in the app folder', async () => {
  const { server } = appFolder();

  await using stub = server;
  const remote = (await provider()).remote(routed(stub));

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
  expect(
    stub.requests('upload').map(({ headers }) => JSON.parse(headers.get('Dropbox-API-Arg') ?? ''))
  ).toContainEqual({
    path: '/head',
    mode: { '.tag': 'update', update: first },
    autorename: false,
    mute: true,
    strict_conflict: true
  });
});

test('lists a folder across pages and treats a folder never written as empty', async () => {
  const { server } = appFolder();

  await using stub = server;
  const remote = (await provider()).remote(routed(stub));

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
  expect(stub.requests('listContinue').length).toBeGreaterThanOrEqual(2);
  expect(stub.requests('list').at(-1)?.body).toStrictEqual({ path: '/chunks' });
});

test('refreshes an expired access token once, saves it and retries the request', async () => {
  const { server, files } = appFolder();

  await using stub = server;
  const dropboxProvider = await provider();
  const saved: SyncTokens[] = [];

  files.set('/head', { bytes: new Uint8Array([9]), rev: 'rev0' });
  stub.once('token', { body: { access_token: 'fresh', expires_in: 14_400 } });
  stub.once('download', ({ headers }) =>
    headers.get('Authorization') === 'Bearer stale'
      ? Response.json({ error_summary: 'expired_access_token/' }, { status: 401 })
      : new Response(null, { status: 500 })
  );
  const session = new TokenSession(
    { accessToken: 'stale', refreshToken: 'refresh', expiresAt: Number.MAX_SAFE_INTEGER },
    {
      request: routed(stub),
      oauth: dropboxProvider.oauth,
      clientId: 'app-key',
      now: () => 1_000,
      save: async (tokens) => {
        saved.push(tokens);
      }
    }
  );

  await expect(dropboxProvider.remote(session.fetch).get('head')).resolves.toMatchObject({
    version: 'rev0'
  });
  expect(saved).toStrictEqual([
    { accessToken: 'fresh', refreshToken: 'refresh', expiresAt: 1_000 + 14_400_000 }
  ]);
  expect(Object.fromEntries(new URLSearchParams(stub.requests('token')[0]?.text))).toStrictEqual({
    grant_type: 'refresh_token',
    refresh_token: 'refresh',
    client_id: 'app-key'
  });
  expect(
    stub.requests('download').map(({ headers }) => headers.get('Authorization'))
  ).toStrictEqual(['Bearer stale', 'Bearer fresh']);
});

test('a refused refresh asks for the account again and keeps the stored tokens', async () => {
  const { server } = appFolder();

  await using stub = server;
  const dropboxProvider = await provider();
  const saved: SyncTokens[] = [];

  stub.once('token', { status: 400, error: { error: 'invalid_grant' } });
  const session = new TokenSession(
    { accessToken: 'expired', refreshToken: 'revoked', expiresAt: 0 },
    {
      request: routed(stub),
      oauth: dropboxProvider.oauth,
      clientId: 'app-key',
      now: () => 1_000,
      save: async (tokens) => {
        saved.push(tokens);
      }
    }
  );

  await expect(dropboxProvider.remote(session.fetch).get('head')).rejects.toMatchObject({
    kind: 'auth',
    reason: 'sync.reconnect_required'
  });
  expect(saved).toStrictEqual([]);
  expect(stub.requests('download')).toStrictEqual([]);
});
