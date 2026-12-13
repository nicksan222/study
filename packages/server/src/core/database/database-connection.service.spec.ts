import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { DatabaseConnection } from './database-connection.service.ts';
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
