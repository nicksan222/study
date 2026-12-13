import { beforeEach, describe, expect, it } from 'vite-plus/test';

import { Db } from './db.ts';
import { activateStagedLibrary, ensurePoolFile, stageWebLibrary } from './files.web.ts';
import { deserializeWebSqlite, openWebSqlite } from './sqlite-runtime.web.ts';

/** The pool's naming contract: a name appears only once its bytes are fully written. */
function poolFiles() {
  const files = new Map<string, string>();
  let failures = 0;

  return {
    files,
    failNextImport: () => (failures = 1),
    exportFile: (name: string) => new TextEncoder().encode(files.get(name)),
    unlink: (name: string) => files.delete(name),
    getFileNames: () => [...files.keys()],
    importDb: (name: string, bytes: Uint8Array) => {
      if (failures-- > 0) return Promise.reject(new Error('Storage quota exceeded'));

      files.set(name, new TextDecoder().decode(bytes));

      return Promise.resolve(bytes.byteLength);
    }
  };
}

describe('Library import in a Web Worker', () => {
  let pool: ReturnType<typeof poolFiles>;

  beforeEach(() => {
    pool = poolFiles();
  });

  it('swaps a staged library in before the database opens, once', async () => {
    pool.files.set('/study.sqlite', 'old').set('/study.sqlite-journal', 'hot');

    await stageWebLibrary('/study.sqlite', new TextEncoder().encode('imported'), pool);
    expect(pool.files.get('/study.sqlite')).toBe('old');

    await activateStagedLibrary('/study.sqlite', pool);
    await activateStagedLibrary('/study.sqlite', pool);
    expect(Object.fromEntries(pool.files)).toEqual({ '/study.sqlite': 'imported' });
  });

  it('keeps the staged library until a failed swap succeeds at the next boot', async () => {
    pool.files.set('/study.sqlite', 'old');
    await stageWebLibrary('/study.sqlite', new TextEncoder().encode('imported'), pool);

    pool.failNextImport();
    await expect(activateStagedLibrary('/study.sqlite', pool)).rejects.toThrow('quota');
    expect(pool.files.has('/study.sqlite.import')).toBe(true);

    await activateStagedLibrary('/study.sqlite', pool);
    expect(Object.fromEntries(pool.files)).toEqual({ '/study.sqlite': 'imported' });
  });
});

describe('A stored library in a Web Worker', () => {
  /** This build's library, after `change` alters it as another build might have left it. */
  async function library(change = '') {
    const db = await Db.open(':memory:');

    try {
      if (change) db.exec(change);

      // Bun hands back a Buffer, which the WebAssembly heap does not accept as a plain array.
      return new Uint8Array(db.serialize());
    } finally {
      db.close();
    }
  }

  /** Stands in for the pool, which opens the stored file as a connection. */
  const stored = (image?: Uint8Array) => () =>
    image ? deserializeWebSqlite(image) : openWebSqlite(':memory:');

  it('opens an empty file, and a library made with this build', async () => {
    await expect(ensurePoolFile('/study.sqlite', null, stored())).resolves.toBeUndefined();
    await expect(
      ensurePoolFile('/study.sqlite', null, stored(await library()))
    ).resolves.toBeUndefined();
  });

  it('refuses a library whose schema baseline this build does not record', async () => {
    const otherBaseline = await library(
      "UPDATE __drizzle_migrations SET name = '1' || substr(name, 2)"
    );

    await expect(
      ensurePoolFile('/study.sqlite', null, stored(otherBaseline))
    ).rejects.toMatchObject({
      kind: 'unsupported',
      reason: 'database.unsupported_baseline'
    });
    await expect(
      ensurePoolFile(
        '/study.sqlite',
        null,
        stored(await library('DROP TABLE __drizzle_migrations'))
      )
    ).rejects.toMatchObject({ reason: 'database.unsupported_baseline' });
  });
});
