import { StudyError } from '@study/contracts';
import { $ } from 'bun';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseLease, OwnershipService } from './ownership.service.ts';

const ownership = new OwnershipService();
const serverDirectory = Bun.fileURLToPath(new URL('../../..', import.meta.url));
let directory: string;
let leases: DatabaseLease[];

const acquire = async (path: string) => {
  const lease = await ownership.acquire(path);
  leases.push(lease);
  return lease;
};

const failureKind = (path: string) =>
  ownership.acquire(path).then(
    () => 'acquired',
    (failure: unknown) => (failure instanceof StudyError ? failure.kind : 'unknown')
  );

beforeEach(async () => {
  directory = (await $`mktemp -d`.text()).trim();
  leases = [];
});

afterEach(async () => {
  await Promise.all(leases.map((lease) => lease.release()));
  await $`rm -rf ${directory}`;
});

describe('OwnershipService', () => {
  test('symlinked and relative aliases of one database share ownership', async () => {
    await $`mkdir ${directory}/real && ln -s ${directory}/real ${directory}/linked`;

    await acquire(`${directory}/real/study.sqlite`);

    expect(await failureKind(`${directory}/linked/study.sqlite`)).toBe('transient');
    expect(await failureKind(`${directory}/real/../real/study.sqlite`)).toBe('transient');

    await Bun.write(`${directory}/real/existing.sqlite`, '');
    await $`ln -s ${directory}/real/existing.sqlite ${directory}/alias.sqlite`;
    const lease = await acquire(`${directory}/alias.sqlite`);

    expect(lease.path).toBe(`${directory}/real/existing.sqlite`);
    expect(await failureKind(`${directory}/linked/existing.sqlite`)).toBe('transient');
  });

  test('hard-linked databases are refused', async () => {
    await Bun.write(`${directory}/study.sqlite`, '');
    await $`ln ${directory}/study.sqlite ${directory}/copy.sqlite`;

    expect(await failureKind(`${directory}/study.sqlite`)).toBe('unsupported');
  });

  test('distinct paths and memory databases are independent', async () => {
    await acquire(`${directory}/one.sqlite`);
    await acquire(`${directory}/two.sqlite`);
    await acquire(':memory:');

    expect(await failureKind(':memory:')).toBe('acquired');
  });

  test('release is idempotent and allows the path to be acquired again', async () => {
    const lease = await ownership.acquire(`${directory}/study.sqlite`);

    await Promise.all([lease.release(), lease.release()]);

    await acquire(`${directory}/study.sqlite`);
  });

  test('a killed owner releases the database', async () => {
    const path = `${directory}/study.sqlite`;
    const owner = Bun.spawn(
      [
        process.execPath,
        '-e',
        `const { OwnershipService } = await import(${JSON.stringify(Bun.fileURLToPath(new URL('./ownership.service.ts', import.meta.url)))});
await new OwnershipService().acquire(${JSON.stringify(path)});
console.log('owned');
await new Promise(() => {});`
      ],
      { cwd: serverDirectory, stdout: 'pipe', stderr: 'inherit' }
    );
    const reader = owner.stdout.getReader();

    expect(new TextDecoder().decode((await reader.read()).value)).toContain('owned');
    expect(await failureKind(path)).toBe('transient');

    owner.kill('SIGKILL');
    await owner.exited;

    await acquire(path);
  });
});
