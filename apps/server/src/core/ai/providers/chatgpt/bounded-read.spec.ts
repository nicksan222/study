import { expect, test } from 'vite-plus/test';

import { boundedStream, readBounded } from './bounded-read.ts';

test('reads fragmented UTF-8 bytes up to the exact body limit', async () => {
  const body = Uint8Array.of(...new TextEncoder().encode('è?'));
  const chunks = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(body.slice(0, 1));
      controller.enqueue(body.slice(1));
      controller.close();
    }
  });

  await expect(readBounded(new Response(chunks), 3)).resolves.toEqual(body);
});

test('cancels the body on overflow and rejects oversized streamed bodies', async () => {
  let cancelled = false;
  const chunks = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.of(1, 2, 3));
    },
    cancel() {
      cancelled = true;
    }
  });

  await expect(readBounded(new Response(chunks), 2)).rejects.toMatchObject({ kind: 'transient' });
  expect(cancelled).toBe(true);

  const stream = new Blob(['one', ' two']).stream().pipeThrough(boundedStream(6));

  await expect(new Response(stream).text()).rejects.toMatchObject({ kind: 'transient' });
});
