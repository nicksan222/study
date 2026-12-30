import { Logger } from '@nestjs/common';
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

it('passes on the progress of the work before its answer', async () => {
  let steps = 0;
  const progressed = () => void steps++;

  expect(await runIsolated(worker, { task: 'progress' }, running(), progressed)).toBe('finished');
  expect(steps).toBe(2);
});

it.each([
  ['refuse', 'invalid_input', 'No such voice'],
  ['throw', 'internal', 'Something broke'],
  ['exit', 'internal', 'isolated-process.fixture.ts stopped without an answer (exit code 3)'],
  // As the system does when memory runs out; there may be enough at the next attempt.
  ['kill', 'transient', 'isolated-process.fixture.ts stopped without an answer (SIGKILL)'],
  // Stopping a service or pressing Ctrl+C reaches its workers too; the work runs again later.
  ['terminate', 'transient', 'isolated-process.fixture.ts stopped without an answer (SIGTERM)'],
  ['interrupt', 'transient', 'isolated-process.fixture.ts stopped without an answer (SIGINT)'],
  ['abort', 'internal', 'isolated-process.fixture.ts stopped without an answer (SIGABRT)']
])('reports a worker that cannot finish: %s', async (task, kind, message) => {
  await expect(runIsolated(worker, { task }, running())).rejects.toMatchObject({ kind, message });
});

it.each([
  ['exit', 'exit code 3', 'The native library is missing'],
  ['throw', 'Something broke', 'perform']
])('logs why a worker crashed: %s', async (task, reason, detail) => {
  const lines: string[] = [];
  const keep = (line: unknown) => lines.push(String(line));

  Logger.overrideLogger({ log: keep, warn: keep, error: keep });
  await expect(runIsolated(worker, { task }, running())).rejects.toThrow();
  await expect(runIsolated(worker, { task: 'refuse' }, running())).rejects.toThrow();
  Logger.overrideLogger(false);

  expect(lines).toEqual([expect.stringContaining(reason)]);
  expect(lines[0]).toContain(detail);
});

it('leaves no worker behind when the process that started it is killed', async () => {
  const connected = Promise.withResolvers<void>();
  const gone = Promise.withResolvers<void>();
  using listener = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: { open: () => connected.resolve(), close: () => gone.resolve(), data: () => undefined }
  });
  const starter = new AbortController();
  const order = { task: 'delegate', port: listener.port };
  const starting = runIsolated(worker, order, starter.signal).catch(() => undefined);

  await connected.promise;
  starter.abort();
  await starting;
  await expect(gone.promise).resolves.toBeUndefined();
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
