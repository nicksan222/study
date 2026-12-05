import { Test } from '@nestjs/testing';

import { Db } from '../../src/core/database/db.ts';
import { replaceFile } from '../../src/core/database/files.ts';
import { createTestResources, temporaryTestDirectory } from '../testing/support/resources.ts';

type TestDatabaseOpenOptions = { migrations: 'current' };

let migrated: Promise<Uint8Array> | undefined;

/** An isolated on-disk database; disposal closes owned connections before removing files. */
export async function createTestDatabase(migrationsFolder?: string) {
  const resources = createTestResources();
  const directory = await temporaryTestDirectory();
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

      await replaceFile(path, bytes);
    }

    return path;
  }

  return {
    dir,
    path,
    prepare,
    async open(options?: TestDatabaseOpenOptions) {
      const { db } = await resources.acquire(async () => {
        await using connection = createTestResources();
        const path = await prepare();
        const module = await Test.createTestingModule({
          providers: [
            {
              provide: Db,
              useFactory: () =>
                connection.acquire(() =>
                  Db.open(path, options?.migrations === 'current' ? undefined : migrationsFolder)
                )
            }
          ]
        }).compile();

        connection.manage(module);
        const db = module.get(Db);

        return { db, close: connection.move().close };
      });

      return db;
    },
    cleanup: resources.close,
    [Symbol.asyncDispose]: resources[Symbol.asyncDispose]
  };
}
