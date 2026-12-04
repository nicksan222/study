import { test } from '@study/testing';

import { maintainTaskCaches, pruneTaskCache } from './task-cache.ts';

/** Sets local modification time with POSIX `touch -t`; the shell builtin cannot. */
function setModified(spawn: test.unit.Context['spawnTestProcessSync'], path: string, time: Date) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${time.getFullYear()}${pad(time.getMonth() + 1)}${pad(time.getDate())}${pad(
    time.getHours()
  )}${pad(time.getMinutes())}.${pad(time.getSeconds())}`;
  const { exitCode, stderr } = spawn(['touch', '-t', stamp, path]);

  if (exitCode !== 0) throw new Error(`touch failed: ${stderr.toString()}`);
}

const listNames = (directory: string) =>
  Array.fromAsync(new Bun.Glob('*').scan({ cwd: directory, dot: true, onlyFiles: false }));

test.unit.stable(
  'task cache evicts old archives with their sidecars and preserves unrelated files',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    await using temp = await temporaryDirectory({ prefix: 'study-task-cache-' });
    const directory = temp.path;

    for (const hash of ['0000000000000001', '0000000000000002']) {
      await Bun.write(`${directory}/${hash}.tar.zst`, new Uint8Array(100));
      await Bun.write(`${directory}/${hash}-meta.json`, '{}');
      await Bun.write(`${directory}/${hash}-manifest.json`, '{}');
      const time = new Date(Date.now() - (hash.endsWith('1') ? 120_000 : 60_000));

      for (const suffix of ['.tar.zst', '-meta.json', '-manifest.json'])
        setModified(spawnTestProcessSync, `${directory}/${hash}${suffix}`, time);
    }

    await Bun.write(`${directory}/unrelated`, 'preserve');
    await pruneTaskCache(directory, { maxBytes: 110 });
    const entries = await listNames(directory);

    expect(entries).toHaveLength(4);
    expect(entries).toContain('unrelated');
    expect(entries).toContain('0000000000000002.tar.zst');
    await pruneTaskCache(directory, { maxAgeMs: 0 });
    expect(await listNames(directory)).toEqual(['unrelated']);
    await pruneTaskCache(`${directory}/missing`);
  }
);

test.unit.stable(
  'transform cache eviction bounds revision history without following symlinks',
  async ({ temporaryDirectory, expect }) => {
    await using temp = await temporaryDirectory({ prefix: 'study-transform-cache-' });
    const directory = temp.path;

    const hash = 'a'.repeat(40);

    await Bun.write(`${directory}/${hash}`, new Uint8Array(100));
    await Bun.write(`${directory}/keep`, 'not a cache entry');
    await Bun.$`ln -s ${`${directory}/keep`} ${`${directory}/${'b'.repeat(40)}`}`.quiet();
    await pruneTaskCache(directory, { format: 'vitest', maxBytes: 50 });
    expect(await Bun.file(`${directory}/${hash}`).exists()).toBe(false);
    expect(await Bun.file(`${directory}/keep`).text()).toBe('not a cache entry');
    expect(await listNames(directory)).toContain('b'.repeat(40));
  }
);

test.unit.stable(
  'a broken Turbo cache does not disable transform-cache retirement',
  async ({ temporaryDirectory, spawnTestProcessSync, expect }) => {
    await using temp = await temporaryDirectory({ prefix: 'study-independent-caches-' });
    const directory = temp.path;

    await Bun.write(`${directory}/.turbo/cache`, 'not a directory');
    const entry = `${directory}/node_modules/.vitest-cache/${'a'.repeat(40)}`;

    await Bun.write(entry, 'expired');
    setModified(spawnTestProcessSync, entry, new Date(2000, 0, 1));
    const results = await maintainTaskCaches(`${directory}/`);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
    expect(await Bun.file(entry).exists()).toBe(false);
  }
);
