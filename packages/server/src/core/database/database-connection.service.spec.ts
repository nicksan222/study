import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { DatabaseConnection } from './database-connection.service.ts';
import { DatabaseService } from './database.service.ts';
import { temporaryDirectory } from './files.ts';
import { LocalSqlite, SqliteStrategy } from './sqlite-strategy.service.ts';

test('Nest opens the library through a local SQLite provider and closes it on shutdown', async () => {
  class LibraryDriver extends LocalSqlite {
    opens = 0;

    override open(...args: Parameters<LocalSqlite['open']>) {
      this.opens++;

      return super.open(...args);
    }
  }

  const driver = new LibraryDriver();
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  })
    .overrideProvider(SqliteStrategy)
    .useValue(driver)
    .compile();

  await module.init();
  const connection = module.get(DatabaseConnection);
  const library = connection.db;

  try {
    expect(await connection.open()).toBe(library);
    expect(driver.opens).toBe(1);
  } finally {
    await module.close();
  }

  await expect(library.transaction(() => true)).rejects.toThrow('closed');
});

test('services share the same device state until the library closes', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  await module.init();
  const database = module.get(DatabaseService);
  const [first, second] = await Promise.all([database.openDevice(), database.openDevice()]);

  try {
    expect(first).toBe(second);
  } finally {
    await module.close();
  }

  await expect(first.transaction(() => true)).rejects.toThrow('closed');
});

test('a failed device open can be retried after the directory becomes available', async () => {
  await using directory = await temporaryDirectory('study-retry-device-');
  const path = directory.path + '/library.db';
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(path)]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const blocker = Bun.file(path + '.device');

    await Bun.write(blocker, 'occupied');
    await expect(database.openDevice()).rejects.toThrow();
    await blocker.delete();
    const device = await database.openDevice();

    expect(await database.openDevice()).toBe(device);
  } finally {
    await module.close();
  }
});
