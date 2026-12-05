import {
  createTestResources as acquireResources,
  spawnScopedProcess,
  spawnTestProcessSync,
  temporaryDirectory as acquireDirectory,
  testPolicy
} from '@study/server/testing/support';
import { assert, onTestFinished, test as nativeTest, vi } from 'vite-plus/test';
import type { TestAPI, TestContext } from 'vite-plus/test';

import { createMockScope } from './mock.ts';

const spawnTestProcess = ((...args: any[]) => {
  const child = Reflect.apply(spawnScopedProcess, undefined, args);

  onTestFinished(() => child[Symbol.asyncDispose]());

  return child;
}) as typeof spawnScopedProcess;

const temporaryDirectory: typeof acquireDirectory = (...args) => {
  const pending = acquireDirectory(...args);

  onTestFinished(() =>
    pending.then(
      (directory) => directory[Symbol.asyncDispose](),
      () => undefined
    )
  );

  return pending;
};

const createTestResources: typeof acquireResources = (...args) => {
  const resources = acquireResources(...args);

  onTestFinished(() => resources.close());

  return resources;
};

const waitFor: typeof vi.waitFor = (callback, options) =>
  vi.waitFor(
    callback,
    typeof options === 'number' ? options : { timeout: testPolicy.asyncTimeout, ...options }
  );

async function withinTestDeadline<T>(event: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    return await Promise.race([
      event,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Test observation timed out')),
          testPolicy.asyncTimeout
        );
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export const test = nativeTest
  .extend('assert', () => assert)
  .extend('createTestResources', () => createTestResources)
  .extend('mock', ({ task: _task }, { onCleanup }) => {
    const scope = createMockScope();

    onCleanup(() => scope.close());

    return scope;
  })
  .extend('spawnTestProcess', () => spawnTestProcess)
  .extend('spawnTestProcessSync', () => spawnTestProcessSync)
  .extend('temporaryDirectory', () => temporaryDirectory)
  .extend('waitFor', () => waitFor)
  .extend('withinTestDeadline', () => withinTestDeadline);

export type UnitAssert = typeof assert;

export type UnitTestContext =
  typeof test extends TestAPI<infer Fixtures> ? TestContext & Fixtures : never;
