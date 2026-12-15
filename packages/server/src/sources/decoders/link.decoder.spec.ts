import { expect, test } from 'vite-plus/test';

import { WebLink } from '../support/web-link.ts';
import { fetchLink } from './link.decoder.ts';

type Route = (url: URL) => Response;

function server(routes: Record<string, Route>) {
  const requested: string[] = [];

  return {
    requested,
    fetch: async (url: URL) => {
      requested.push(url.href);
      const route = routes[url.href];

      return route ? route(url) : new Response('missing', { status: 404 });
    }
  };
}

test('links follow validated redirects and report the final page', async () => {
  const site = server({
    'https://example.test/start': () =>
      new Response(null, { status: 302, headers: { location: '/notes/page.html' } }),
    'https://example.test/notes/page.html': () =>
      new Response('<p>Hello</p>', {
        headers: { 'content-type': 'application/xhtml+xml; charset=utf-8' }
      })
  });
  const page = await fetchLink('  https://example.test/start ', { fetch: site.fetch });

  expect(site.requested).toStrictEqual([
    'https://example.test/start',
    'https://example.test/notes/page.html'
  ]);
  expect(page).toMatchObject({
    url: 'https://example.test/notes/page.html',
    mime: 'text/html',
    name: 'page.html'
  });
  expect(new TextDecoder().decode(page.bytes)).toBe('<p>Hello</p>');
});

test('links reject unsupported addresses, redirect targets and loops', async () => {
  for (const address of ['ftp://example.test/', 'https://user:pass@example.test/', 'not a url'])
    expect(() => WebLink.parse(address)).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );

  const site = server({
    'https://example.test/file': () =>
      new Response(null, { status: 301, headers: { location: 'file:///etc/passwd' } }),
    'https://example.test/loop': () =>
      new Response(null, { status: 302, headers: { location: '/loop' } }),
    'https://example.test/nowhere': () => new Response(null, { status: 302 })
  });

  for (const path of ['file', 'loop', 'nowhere'])
    await expect(
      fetchLink(`https://example.test/${path}`, { fetch: site.fetch, maxRedirects: 2 })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
});

test('links classify status failures and bound page size', async () => {
  const site = server({
    'https://example.test/busy': () => new Response('', { status: 429 }),
    'https://example.test/down': () => new Response('', { status: 503 }),
    'https://example.test/declared': () =>
      new Response('x', { headers: { 'content-length': '100' } }),
    'https://example.test/streamed': () => new Response('x'.repeat(64))
  });

  for (const [path, kind] of [
    ['busy', 'rate_limited'],
    ['down', 'transient'],
    ['gone', 'invalid_input'],
    ['declared', 'invalid_input'],
    ['streamed', 'invalid_input']
  ] as const)
    await expect(
      fetchLink(`https://example.test/${path}`, { fetch: site.fetch, maxBytes: 10 })
    ).rejects.toMatchObject({ kind });
});

test('links report cancellation separately from network failure', async () => {
  const controller = new AbortController();

  controller.abort();
  await expect(
    fetchLink('https://example.test/', {
      signal: controller.signal,
      fetch: (_url, init) => Promise.reject(init.signal?.reason)
    })
  ).rejects.toMatchObject({ kind: 'cancelled' });
  await expect(
    fetchLink('https://example.test/', { fetch: () => Promise.reject(new TypeError('offline')) })
  ).rejects.toMatchObject({ kind: 'transient' });
});
