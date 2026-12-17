import { expect, test } from 'vite-plus/test';

import type { EngineHandle } from './database-engine.ts';
import { LibraryEngine } from './library.engine.ts';
import { LocalEngine } from './local.engine.ts';
import { TursoEngine } from './turso.engine.ts';

/** Engines that only say who was asked to open the library. */
function engines(recognised: boolean) {
  const opened: string[] = [];
  const handle = {} as EngineHandle;

  class Local extends LocalEngine {
    override open(path: string) {
      opened.push(`local ${path}`);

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

  const local = new Local();

  return { opened, library: new LibraryEngine(local, new Turso(local)) };
}

test.for([
  { recognised: true, engine: 'turso' },
  { recognised: false, engine: 'local' }
])('a library Turso recognises ($recognised) opens on $engine', async ({ recognised, engine }) => {
  const { opened, library } = engines(recognised);

  await library.open('library.db');

  expect(opened).toEqual([`${engine} library.db`]);
});
