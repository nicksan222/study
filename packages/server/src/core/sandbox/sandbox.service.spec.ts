import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';

import { SandboxService } from './sandbox.service.ts';
import type { SandboxRun } from './sandbox.service.types.ts';

const module = await Test.createTestingModule({ providers: [SandboxService] }).compile();

const sandbox = module.get(SandboxService);

const run = (code: string, options: Partial<SandboxRun> = {}) =>
  sandbox.run({
    code,
    functions: ['study.pages.list', 'study.pages.get'],
    call: async (path, json) => JSON.stringify({ path, input: json && JSON.parse(json) }),
    signal: new AbortController().signal,
    ...options
  });

const failure = async (code: string, options?: Partial<SandboxRun>) => {
  const outcome = await run(code, options);

  if (outcome.status !== 'failed') throw new Error(`Expected a failure, got ${outcome.json}`);

  return outcome.error;
};

test('returns the value of the code with its console output', async () => {
  const outcome = await run(`
    console.log('total', { items: 2 });
    return { total: [1, 2, 3].reduce((sum, item) => sum + item), big: 9007199254740993n };
  `);

  expect(outcome).toEqual({
    status: 'done',
    json: '{"total":6,"big":"9007199254740993"}',
    logs: 'total {"items":2}\n'
  });
});

test('answers calls made one after another and together', async () => {
  const outcome = await run(`
    const first = await study.pages.list({ limit: 1 });
    const rest = await Promise.all([study.pages.get({ id: 7n }), study.pages.get()]);
    return [first, ...rest];
  `);

  expect(outcome).toMatchObject({
    json: JSON.stringify([
      { path: 'study.pages.list', input: { limit: 1 } },
      { path: 'study.pages.get', input: { id: '7' } },
      { path: 'study.pages.get', input: '' }
    ])
  });
});

test('throws a refused call inside the code, which may handle it', async () => {
  const call = () => Promise.reject(new StudyError('not_found', 'Page missing'));

  await expect(
    run('try { await study.pages.get({}); } catch (e) { return [e.kind, e.message]; }', { call })
  ).resolves.toMatchObject({ json: '["not_found","Page missing"]' });
  await expect(failure('\nawait study.pages.get({});', { call })).resolves.toMatchObject({
    name: 'StudyError',
    message: 'Page missing'
  });
});

test('reports where the submitted code failed', async () => {
  await expect(failure('const a = 1;\nmissing();')).resolves.toMatchObject({
    name: 'ReferenceError',
    stack: expect.stringContaining('code.js:2')
  });
  await expect(failure('return (;')).resolves.toMatchObject({ name: 'SyntaxError' });
  await expect(failure('await new Promise(() => {})')).resolves.toMatchObject({
    message: 'The code waits for something that never happens.'
  });
});

test('offers the language and nothing of the host', async () => {
  const names = [
    'fetch',
    'process',
    'Bun',
    'require',
    'self',
    'postMessage',
    'Worker',
    'WebAssembly',
    'XMLHttpRequest',
    'navigator',
    'indexedDB',
    'setTimeout',
    'importScripts'
  ];
  const outcome = await run(
    `return ${JSON.stringify(names)}.filter((name) => name in globalThis
       || new Function('return typeof ' + name)() !== 'undefined');`
  );

  expect(outcome).toMatchObject({ json: '[]' });
  await expect(failure("await import('node:fs')")).resolves.toBeDefined();
});

test.each([
  ['a loop', 'while (true) {}'],
  ['a loop that catches errors', 'for (;;) { try { for (;;) {} } catch {} }'],
  ['a loop after a call', 'await study.pages.list({}); while (true) {}'],
  ['a loop while encoding the result', 'return { toJSON() { for (;;) {} } };']
])('stops %s when its compute time is spent', async (_name, code) => {
  await expect(failure(code, { limits: { computeMs: 200 } })).resolves.toMatchObject({
    name: 'TimeoutError'
  });
});

test('contains runaway memory and recursion', async () => {
  await expect(
    failure("const all = []; for (;;) all.push('x'.repeat(100000) + all.length);", {
      limits: { memoryBytes: 4 * 1024 * 1024 }
    })
  ).resolves.toBeDefined();
  await expect(failure('const f = () => f() + 1; f();')).resolves.toBeDefined();
  await expect(run('return 1')).resolves.toMatchObject({ json: '1' });
});

test('does not count time spent waiting for a call', async () => {
  const release = Promise.withResolvers<string>();
  const called = Promise.withResolvers<void>();
  const running = run('return await study.pages.list({})', {
    call: () => {
      called.resolve();

      return release.promise;
    },
    limits: { computeMs: 100 }
  });

  await called.promise;
  // The wait itself is under test: it is longer than the compute time and the grace after it.
  await Bun.sleep(1_300);
  release.resolve('"late"');
  await expect(running).resolves.toMatchObject({ status: 'done', json: '"late"' });
});

test('ends at once when cancelled', async () => {
  const cancellation = new AbortController();
  const running = run('await study.pages.list({})', {
    signal: cancellation.signal,
    call: () => {
      cancellation.abort(new Error('Stopped'));

      return new Promise(() => {});
    }
  });

  await expect(running).rejects.toThrow('Stopped');
});

test('limits console output', async () => {
  await expect(
    run("for (let i = 0; i < 100; i++) console.log('x'.repeat(50));", {
      limits: { logCharacters: 120 }
    })
  ).resolves.toMatchObject({ logs: expect.stringMatching(/^[x\n]{120}$/) });
});
