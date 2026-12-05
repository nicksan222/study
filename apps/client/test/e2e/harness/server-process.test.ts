import { test } from '@study/testing';

import { openPeer } from './server-process.ts';

test.unit.stable(
  'the HTTP peer forwards a decoded response body with matching framing',
  async ({ expect }) => {
    const body = 'A compressed source document';
    const compressed = Bun.gzipSync(new TextEncoder().encode(body));
    const upstream = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: () =>
        new Response(compressed, {
          headers: {
            'content-encoding': 'gzip',
            'content-length': String(compressed.byteLength),
            'content-type': 'text/plain'
          }
        })
    });
    const peer = openPeer({ fetch });

    try {
      const response = await fetch(new URL('/fetch', peer.url), {
        headers: { 'x-study-fetch-target': upstream.url.href }
      });

      expect(response.headers.get('content-encoding')).toBeNull();
      expect(response.headers.get('content-type')).toBe('text/plain');
      expect(await response.text()).toBe(body);
    } finally {
      await Promise.all([peer.stop(true), upstream.stop(true)]);
    }
  }
);
