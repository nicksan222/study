import { expect, test } from 'vite-plus/test';

import type { Library } from './database-engine.ts';
import { LibraryEngine } from './library.engine.ts';
import { SqliteEngine } from './sqlite/sqlite.engine.ts';
import { TursoEngine } from './turso/turso.engine.ts';

/** Engines that only say who was asked to open the library. */
function engines(recognised: boolean) {
  const opened: string[] = [];
  const handle = {} as Library;

  class Local extends SqliteEngine {
    override open(path: string) {
      opened.push(`sqlite ${path}`);

      return Promise.resolve(handle);
    }
  }

  class Turso extends TursoEngine {
    override serves() {
      return Promise.resolve(recognised);
    }

    override open(path: string) {
      opened.push(`turso ${path}`);

      return Promise.resolve(handle);
    }
  }

  return { opened, library: new LibraryEngine(new Local(), new Turso()) };
}

test.for([
  { recognised: true, engine: 'turso' },
  { recognised: false, engine: 'sqlite' }
])('a library Turso recognises ($recognised) opens on $engine', async ({ recognised, engine }) => {
  const { opened, library } = engines(recognised);

  await library.open('library.db', () => {});

  expect(opened).toEqual([`${engine} library.db`]);
});
