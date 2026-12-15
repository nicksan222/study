import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { $ } from 'bun';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vite-plus/test';

import { spawnScopedProcess } from '../../../test/testing/support/process.ts';
import { temporaryTestDirectory } from '../../../test/testing/support/resources.ts';
import { StudyError } from '../../api/errors.ts';
import { DatabaseLease, loopbackPort, OwnershipService } from './ownership.service.ts';

let ownership: OwnershipService;

let module: TestingModule;

beforeAll(async () => {
  module = await Test.createTestingModule({ providers: [OwnershipService] }).compile();

  ownership = module.get(OwnershipService);
});

afterAll(() => module?.close());

const serverDirectory = Bun.fileURLToPath(new URL('../../..', import.meta.url));

const serviceModule = Bun.fileURLToPath(new URL('./ownership.service.ts', import.meta.url));

const leases: DatabaseLease[] = [];

async function acquire(path: string): Promise<DatabaseLease> {
  const lease = await ownership.acquire(path);

  leases.push(lease);

  return lease;
}

function failureKind(path: string): Promise<string> {
  return ownership.acquire(path).then(
    async (lease) => {
      await lease.release();

      return 'acquired';
    },
    (failure: unknown) => (failure instanceof StudyError ? failure.kind : 'unknown')
  );
}

afterEach(async () => {
  await Promise.all(leases.splice(0).map((lease) => lease.release()));
});

describe('OwnershipService', () => {
  test('symlinked and relative aliases of one database share ownership', async () => {
    await using directory = await temporaryTestDirectory();
    const root = directory.path;

    await Bun.write(`${root}/real/existing.sqlite`, '');
    await $`ln -s ${root}/real ${root}/linked`;
    await $`ln -s ${root}/real/existing.sqlite ${root}/alias.sqlite`;

    await acquire(`${root}/real/study.sqlite`);

    expect(await failureKind(`${root}/linked/study.sqlite`)).toBe('transient');
    expect(await failureKind(`${root}/real/../real/study.sqlite`)).toBe('transient');

    const lease = await acquire(`${root}/alias.sqlite`);

    expect(lease.path).toBe(Bun.resolveSync(`${root}/real/existing.sqlite`, '/'));
    expect(await failureKind(`${root}/linked/existing.sqlite`)).toBe('transient');
  });

  test('hard-linked databases are refused', async () => {
    await using directory = await temporaryTestDirectory();
    const root = directory.path;

    await Bun.write(`${root}/study.sqlite`, '');
    await $`ln ${root}/study.sqlite ${root}/copy.sqlite`;

    expect(await failureKind(`${root}/study.sqlite`)).toBe('unsupported');
  });

  test('distinct paths and memory databases are independent', async () => {
    await using directory = await temporaryTestDirectory();

    await acquire(`${directory.path}/one.sqlite`);
    await acquire(':memory:');

    expect(await failureKind(`${directory.path}/two.sqlite`)).toBe('acquired');
    expect(await failureKind(':memory:')).toBe('acquired');
  });

  test('release is idempotent and allows the path to be acquired again', async () => {
    await using directory = await temporaryTestDirectory();
    const path = `${directory.path}/study.sqlite`;
    const lease = await ownership.acquire(path);

    await Promise.all([lease.release(), lease.release()]);

    expect(await failureKind(path)).toBe('acquired');
  });

  // 0000ec23 used to map to 61475, a port the Windows CI runner reserves.
  test.each([
    ['00000000', 1024],
    ['0000ec23', 13347],
    ['ffffffff', 25599]
  ])('digest %s maps to a registered loopback port', (digest, port) => {
    expect(loopbackPort(digest)).toBe(port);
  });

  test('a killed owner releases the database', async () => {
    await using directory = await temporaryTestDirectory();
    const path = `${directory.path}/study.sqlite`;

    await using owner = spawnScopedProcess(
      [
        process.execPath,
        '-e',
        `const { Test } = await import('@nestjs/testing');
const { OwnershipService } = await import(${JSON.stringify(serviceModule)});
const module = await Test.createTestingModule({ providers: [OwnershipService] }).compile();
await module.get(OwnershipService).acquire(${JSON.stringify(path)});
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

    expect(await failureKind(path)).toBe('acquired');
  });
});
