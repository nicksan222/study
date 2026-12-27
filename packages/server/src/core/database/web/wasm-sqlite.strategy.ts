import { Injectable } from '@nestjs/common';

import { DatabaseStrategy } from '../strategies/database.strategy.ts';
import type { Library } from '../strategies/database.strategy.ts';
import { librarySize } from '../strategies/library-size.ts';
import { WasmSqlite } from './wasm-sqlite.ts';

/** The library as SQLite compiled to WebAssembly, in the browser's private storage. */
@Injectable()
export class WasmSqliteStrategy extends DatabaseStrategy {
  constructor(private readonly sqlite: WasmSqlite) {
    super();
  }

  async open(path: string): Promise<Library> {
    const connection = await this.sqlite.migrated(path);
    const { orm } = connection;

    return {
      orm,
      close: async () => connection.close(),
      copy: async (target, maximumBytes) => {
        if ((await librarySize(orm)) > maximumBytes)
          throw new RangeError('Snapshot exceeds size bound');

        // Copying the complete file between operations is far quicker than rebuilding it.
        await this.sqlite.write(target, await this.sqlite.read(path));
      }
    };
  }
}
