import { createTestResources, temporaryDirectory } from '@study/testing/resources';

import { Db } from './db.ts';
import { ensurePrivateFile } from './files.ts';

type TestDatabaseOpenOptions = { migrations: 'current' };

let migrated: Promise<Uint8Array> | undefined;

/** An isolated on-disk database; disposal closes owned connections before removing files. */
export async function createTestDatabase(migrationsFolder?: string) {
  const resources = createTestResources();
  const directory = await temporaryDirectory();
  const dir = directory.path;
  const path = `${dir}/${crypto.randomUUID()}.db`;

  resources.defer(() => directory[Symbol.asyncDispose]());
  let preparing: Promise<string> | undefined;

  function prepare(): Promise<string> {
    return (preparing ??= prepareOnce());
  }

  async function prepareOnce() {
    if (migrationsFolder !== undefined || (await Bun.file(path).exists())) return path;

    if (!migrated) {
      migrated = (async () => {
        const db = await Db.open(path);

        db.close();

        return Bun.file(path).bytes();
      })();
      await migrated;
    } else {
      const bytes = await migrated;

      await ensurePrivateFile(path);
      await Bun.write(path, bytes);
    }

    return path;
  }

  return {
    dir,
    path,
    prepare,
    open: (options?: TestDatabaseOpenOptions) =>
      resources.acquire(async () => {
        const path = await prepare();

        return options?.migrations === 'current' ? Db.open(path) : Db.open(path, migrationsFolder);
      }),
    cleanup: resources.close,
    [Symbol.asyncDispose]: resources[Symbol.asyncDispose]
  };
}
