import { expect, it } from 'vite-plus/test';

import { runIsolated } from './isolated-process.ts';

const worker = new URL('./isolated-process.fixture.ts', import.meta.url);

const running = () => new AbortController().signal;

it('sends typed arrays there and back unchanged', async () => {
  const samples = Float32Array.from([0.25, -0.5, 1]);

  const doubled = await runIsolated<Float32Array>(worker, { task: 'double', samples }, running());

  expect(doubled).toEqual(Float32Array.from([0.5, -1, 2]));
});

it('carries large answers', async () => {
  const samples = new Float32Array(4_000_000).fill(0.5);

  const doubled = await runIsolated<Float32Array>(worker, { task: 'double', samples }, running());

  expect([doubled.length, doubled[0], doubled.at(-1)]).toEqual([4_000_000, 1, 1]);
});

it.each([
  ['refuse', 'invalid_input', 'No such voice'],
  ['throw', 'internal', 'Something broke'],
  ['exit', 'internal', 'An isolated process stopped without an answer']
])('reports a worker that cannot finish: %s', async (task, kind, message) => {
  await expect(runIsolated(worker, { task }, running())).rejects.toMatchObject({ kind, message });
});

it('kills the worker when it is cancelled', async () => {
  const cancellation = new AbortController();
  const waiting = runIsolated(worker, { task: 'hang' }, cancellation.signal);

  cancellation.abort();

  await expect(waiting).rejects.toMatchObject({ kind: 'cancelled' });
  await expect(runIsolated(worker, { task: 'hang' }, cancellation.signal)).rejects.toMatchObject({
    kind: 'cancelled'
  });
});
