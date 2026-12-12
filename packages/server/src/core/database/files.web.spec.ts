import { beforeEach, describe, expect, it } from 'vite-plus/test';

import { activateStagedLibrary, stageWebLibrary } from './files.web.ts';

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
