import { describe, expect, it } from 'vite-plus/test';

import { AsyncLocalStorage, AsyncResource } from './async-hooks.ts';

type Frame = { name: string; outer: Frame | undefined };

describe('AsyncLocalStorage', () => {
  it('restores a scope even when its callback replaces the store', () => {
    const storage = new AsyncLocalStorage<string>();

    const replace = () => storage.enterWith('changed');

    storage.run('outer', () => {
      storage.run('inner', replace);
      expect(storage.getStore()).toBe('outer');
    });
    expect(storage.getStore()).toBeUndefined();
  });

  it('keeps the store while run is synchronous, and drops it at the first await', async () => {
    const storage = new AsyncLocalStorage<string>();
    const seen: (string | undefined)[] = [];
    const result = storage.run('attempt', async () => {
      seen.push(storage.getStore());
      await undefined;
      seen.push(storage.getStore());

      return 'done';
    });

    seen.push(storage.getStore());

    await expect(result).resolves.toBe('done');
    expect(seen).toEqual(['attempt', undefined, undefined]);
  });

  it('nests frames as workflow steps do, restoring the outer one when a run returns or throws', () => {
    const storage = new AsyncLocalStorage<Frame>();
    const enter = (name: string, work: () => void) =>
      storage.run({ name, outer: storage.getStore() }, work);
    const chains: string[][] = [];
    const chain = () => {
      const names: string[] = [];

      for (let frame = storage.getStore(); frame; frame = frame.outer) names.push(frame.name);

      chains.push(names);
    };
    const fail = () => {
      throw new Error('step failed');
    };
    const failingStep = () => enter('failing', fail);

    enter('outer', () => {
      enter('inner', chain);
      chain();
      expect(failingStep).toThrow('step failed');
      chain();
      storage.exit(chain);
      chain();
    });
    chain();

    expect(chains).toEqual([['inner', 'outer'], ['outer'], ['outer'], [], ['outer'], []]);
  });
});

describe('AsyncResource', () => {
  it('runs a scope in place with its receiver and arguments, as Nest interceptors call it', () => {
    const receiver = { prefix: 'rpc' };
    const scope = new AsyncResource();

    expect(
      scope.runInAsyncScope(
        function (this: typeof receiver, operation: string) {
          return `${this.prefix}:${operation}`;
        },
        receiver,
        'notes.list'
      )
    ).toBe('rpc:notes.list');
  });
});
