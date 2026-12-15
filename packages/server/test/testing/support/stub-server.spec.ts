import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { defineStub } from './stub-server.ts';

const library = defineStub({
  routes: {
    book: {
      method: 'GET',
      path: '/books/:shelf/:id',
      response: z.object({ title: z.string() }),
      error: z.object({ error: z.string() })
    },
    shelve: {
      method: 'POST',
      path: '/books',
      request: z.object({ title: z.string() }),
      response: z.object({ id: z.number() }),
      default: { status: 201, body: { id: 1 } }
    }
  }
});

test('answers each request with the next queued reply, then the route default', async () => {
  await using stub = library
    .start()
    .once('book', { body: { title: 'First' } }, { status: 404, error: { error: 'missing' } })
    .once('shelve', { body: { id: 7 } });
  const get = (path: string) => fetch(new URL(path, stub.url));
  const post = () =>
    fetch(new URL('/books', stub.url), { method: 'POST', body: '{"title":"Dune"}' });

  await expect(get('/books/a/1').then((response) => response.json())).resolves.toStrictEqual({
    title: 'First'
  });
  const missing = await get('/books/a/2');

  expect([missing.status, await missing.json()]).toStrictEqual([404, { error: 'missing' }]);
  expect((await post()).status).toBe(200);
  expect((await post()).status).toBe(201);
  expect(stub.requests('book').map(({ params }) => params)).toStrictEqual([
    { shelf: 'a', id: '1' },
    { shelf: 'a', id: '2' }
  ]);
  expect(stub.requests('shelve').map(({ body }) => body)).toStrictEqual([
    { title: 'Dune' },
    { title: 'Dune' }
  ]);
});

test('records requests without a route or a reply and answers 501', async () => {
  await using stub = library.start();
  const unrouted = await fetch(new URL('/authors', stub.url));
  const unanswered = await fetch(new URL('/books/a/1', stub.url));

  expect([unrouted.status, unanswered.status]).toStrictEqual([501, 501]);
  await Promise.all([unrouted.text(), unanswered.text()]);
  expect(stub.unexpected.map(({ path }) => path)).toStrictEqual(['/authors', '/books/a/1']);
  expect(stub.requests()).toStrictEqual([]);
});

test('handler replies observe the request and may answer raw responses', async () => {
  await using stub = library
    .start()
    .always('book', ({ params }) =>
      params.id === 'raw'
        ? new Response('not json', { status: 502 })
        : { body: { title: params.id } }
    );
  const raw = await fetch(new URL('/books/a/raw', stub.url));

  expect([raw.status, await raw.text()]).toStrictEqual([502, 'not json']);
  await expect(
    fetch(new URL('/books/a/Emma', stub.url)).then((response) => response.json())
  ).resolves.toStrictEqual({ title: 'Emma' });
});

test('rejects scripted replies outside the route schemas', async () => {
  await using stub = library.start();

  expect(() => stub.once('book', { body: { title: 1 } } as never)).toThrow(TypeError);
  expect(() => stub.once('shelve', { status: 409, error: 'conflict' } as never)).toThrow(
    'declares no error schema'
  );
});
