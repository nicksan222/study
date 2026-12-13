import type { OpenAPI } from '@orpc/openapi';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { afterAll, beforeAll, expect, test } from 'vite-plus/test';

import { contract } from '../../api/contract.ts';
import { projectIdSchema } from '../../api/ids.ts';
import { DatabaseService } from '../database/database.service.ts';
import { projects } from '../database/index.ts';
import { openApiMethods } from './openapi-document.ts';
import { openApiDocumentPath } from './openapi-metadata.ts';

let server: TestApp;

let documentResponse: Response;

let spec: OpenAPI.Document;

beforeAll(async () => {
  server = await createTestApp({ databasePath: ':memory:', modelUpdateNotices: false });
  documentResponse = await fetch(server.url + openApiDocumentPath);
  spec = await documentResponse.json();
});

afterAll(async () => {
  await server?.close();
});

function operations() {
  return Object.entries(spec.paths ?? {}).flatMap(([path, item]) =>
    openApiMethods.flatMap((method) => {
      const operation = item?.[method];

      return operation?.operationId ? [{ path, method, operation }] : [];
    })
  );
}

function route(operationId: string) {
  const matches = operations().filter((route) => route.operation.operationId === operationId);

  expect(matches).toHaveLength(1);
  const [route] = matches;

  return { ...route, url: server.url + spec.servers?.[0]?.url + route.path };
}

function request(operationId: string, input: unknown, signal?: AbortSignal) {
  const { url, method } = route(operationId);

  return fetch(url, {
    method: method.toUpperCase(),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    signal
  });
}

test('serves an OpenAPI operation for each contract procedure and gives Swagger the same document', async () => {
  expect(documentResponse.status).toBe(200);
  expect(documentResponse.headers.get('content-type')).toContain('application/json');
  expect(spec.openapi).toBe('3.1.1');
  expect(spec.servers).toStrictEqual([{ url: '/api' }]);
  expect(
    operations()
      .map(({ operation }) => operation.operationId)
      .sort()
  ).toStrictEqual(
    Object.entries(contract)
      .flatMap(([feature, procedures]) =>
        Object.keys(procedures).map((procedure) => feature + '.' + procedure)
      )
      .sort()
  );
  const head = await fetch(server.url + openApiDocumentPath, { method: 'HEAD' });
  const ui = await fetch(server.url + '/docs');
  const script = await fetch(server.url + '/docs/swagger-ui-init.js');

  expect(head.status).toBe(200);
  expect(head.headers.get('content-type')).toContain('application/json');
  expect(await head.text()).toBe('');
  expect(ui.status).toBe(200);
  expect(await ui.text()).toContain('swagger-ui-bundle.js');
  expect(script.status).toBe(200);
  expect(await script.text()).toContain(JSON.stringify(openApiDocumentPath));
});

test('allows Swagger calls from the bound loopback origin and rejects foreign origins', async () => {
  const { url, method } = route('system.health');
  const call = (origin: string) =>
    fetch(url, {
      method: method.toUpperCase(),
      headers: { origin, 'content-type': 'application/json' },
      body: '{}'
    });

  const local = await call(server.url);
  const foreign = await call('http://127.0.0.1:19000');

  expect(local.status).toBe(200);
  expect(await local.json()).toMatchObject({ protocolVersion: 1 });
  expect(foreign.status).toBe(403);
});

test('references the shared Project and Document entities without losing rich-text leaves', () => {
  expect(route('projects.get').operation.responses?.[200]).toHaveProperty(
    ['content', 'application/json', 'schema'],
    { $ref: '#/components/schemas/Project' }
  );
  expect(spec.components?.schemas?.Project).toHaveProperty(['properties', 'id', 'type'], 'string');
  expect(route('pages.save').operation.requestBody).toHaveProperty(
    [
      'content',
      'application/json',
      'schema',
      'properties',
      'document',
      'properties',
      'blocks',
      'items',
      'properties',
      'content',
      'anyOf',
      2,
      'properties',
      'items',
      'items',
      'properties',
      'inlines',
      'items',
      'anyOf',
      0,
      'properties',
      'text',
      'type'
    ],
    'string'
  );
  expect(route('notes.replySnapshot').operation.responses?.[200]).toHaveProperty(
    [
      'content',
      'application/json',
      'schema',
      'properties',
      'context',
      'properties',
      'inputs',
      'items',
      'properties',
      'document'
    ],
    { $ref: '#/components/schemas/Document' }
  );
  expect(spec.components?.schemas?.Document).toHaveProperty(
    [
      'properties',
      'blocks',
      'items',
      'properties',
      'content',
      'anyOf',
      3,
      'properties',
      'rows',
      'items',
      'properties',
      'cells',
      'items',
      'properties',
      'paragraphs',
      'items',
      'items',
      'anyOf',
      0,
      'properties',
      'marks',
      'items'
    ],
    {
      type: 'string',
      enum: ['strong', 'emphasis', 'code', 'strike', 'subscript', 'superscript']
    }
  );
});

test('accepts and returns full-width decimal IDs and publishes typed failures', async () => {
  const id = projectIdSchema.parse(9007199254740993n);
  const db = server.get(DatabaseService);

  await db.transaction(['projects'], (tx) =>
    tx.orm.insert(projects).values({ id, name: 'Large ID', created_at: 1n, updated_at: 1n }).run()
  );

  const found = await request('projects.get', { id: id.toString() });
  const missing = await request('projects.get', { id: '9223372036854775807' });
  const invalid = await request('projects.get', { id: 'not-an-id' });
  const number = await request('projects.get', { id: Number(id) });
  const nestedNumber = await request('notes.setItemArchived', {
    noteId: '1',
    target: { kind: 'source', id: Number(id) },
    archived: true
  });

  expect(found.status).toBe(200);
  expect(await found.json()).toMatchObject({ id: id.toString(), name: 'Large ID' });
  expect(missing.status).toBe(404);
  expect(await missing.json()).toMatchObject({ kind: 'not_found', retryAfterMs: null });
  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ kind: 'invalid_input' });
  expect(number.status).toBe(400);
  expect(await number.json()).toMatchObject({ kind: 'invalid_input' });
  expect(nestedNumber.status).toBe(400);
  expect(await nestedNumber.json()).toMatchObject({ kind: 'invalid_input' });
  expect(route('projects.get').operation.responses?.default).toMatchObject({
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Failure' } } }
  });
  const { url, method } = route('projects.get');
  const malformed = await fetch(url, {
    method: method.toUpperCase(),
    headers: { 'content-type': 'application/json' },
    body: '{"id":'
  });

  expect(malformed.status).toBe(400);
  expect(await malformed.json()).toMatchObject({ kind: 'invalid_input' });
});

test('uploads and exports binary data as base64 while RPC preserves native bytes', async () => {
  const bytes = Uint8Array.of(0, 1, 128, 255);
  const base64 = bytes.toBase64();
  const input = {
    name: 'samples.bin',
    projectId: null,
    bytes: base64
  };
  const invalid = await request('sources.create', { ...input, bytes: 'invalid bytes!!!' });
  const response = await request('sources.create', input);

  expect(invalid.status).toBe(400);
  expect(await invalid.json()).toMatchObject({ kind: 'invalid_input' });
  expect(response.status).toBe(200);
  const source = await response.json();
  const exported = await request('sources.sourceExport', { id: source.id });
  const rpc = await server.client.sources.sourceExport({
    id: BigInt(source.id)
  });

  expect(exported.status).toBe(200);
  expect(await exported.json()).toMatchObject({ bytes: base64, source: { id: source.id } });
  expect(rpc.bytes).toStrictEqual(bytes);
  expect(route('sources.create').operation.requestBody).toMatchObject({
    content: {
      'application/json': {
        schema: { properties: { bytes: { type: 'string', contentEncoding: 'base64' } } }
      }
    }
  });
  expect(route('materials.exportMaterialVersion').operation.responses?.[200]).toMatchObject({
    content: {
      'application/json': {
        schema: { properties: { bytes: { type: 'string', contentEncoding: 'base64' } } }
      }
    }
  });
});

test('documents void success without a response body', async () => {
  expect(route('auth.signOut').operation.responses?.[200]).toStrictEqual({
    description: 'OK'
  });
  const signedOut = await request('auth.signOut', {});

  expect(signedOut.status).toBe(200);
  expect(signedOut.headers.get('content-type')).toBeNull();
  expect(await signedOut.text()).toBe('');
});

async function nextProjectChange(response: Response) {
  let received = '';

  for await (const chunk of response.body!.pipeThrough(new TextDecoderStream())) {
    received += chunk;

    if (/data:.*"projects"/.test(received)) return received;
  }

  return received;
}

test('advertises and streams committed changes using text/event-stream', async () => {
  const controller = new AbortController();

  try {
    expect(route('system.changes').operation.responses?.[200]).toMatchObject({
      content: { 'text/event-stream': expect.any(Object) }
    });
    const stream = await request('system.changes', {}, controller.signal);

    expect(stream.status).toBe(200);
    expect(stream.headers.get('content-type')).toContain('text/event-stream');
    const changed = nextProjectChange(stream);
    const created = await request('projects.create', { name: 'REST stream fixture' });

    expect(created.status).toBe(200);
    await expect(changed).resolves.toMatch(/data:.*"projects"/);
  } finally {
    controller.abort();
  }
});
