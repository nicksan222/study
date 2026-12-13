import { expect, test } from 'vite-plus/test';

import { openSyncMetadata } from './sync-metadata.ts';

const database = 'study.sqlite';

const cursor = database + '-info';

const recovery = database + '-replace-base-apply';

class MetadataFiles {
  private readonly files = new Map<string, Uint8Array>();
  shortWrite = false;
  readonly directory = {
    getFileHandle: async (name: string) => ({
      createSyncAccessHandle: async () => this.file(name)
    })
  } as unknown as FileSystemDirectoryHandle;

  seed(name: string, value: string) {
    this.files.set(name, new TextEncoder().encode(value));
  }

  private file(name: string) {
    const bytes = () => this.files.get(name) ?? new Uint8Array();

    return {
      getSize: () => bytes().length,
      read(buffer: Uint8Array) {
        const content = bytes().subarray(0, buffer.length);

        buffer.set(content);

        return content.length;
      },
      write: (buffer: Uint8Array) => {
        const written = this.shortWrite ? Math.floor(buffer.length / 2) : buffer.length;
        const content = new Uint8Array(Math.max(written, bytes().length));

        content.set(bytes());
        content.set(buffer.subarray(0, written));
        this.files.set(name, content);
        this.shortWrite = false;

        return written;
      },
      truncate: (size: number) => this.files.set(name, bytes().slice(0, size)),
      flush() {}
    };
  }
}

test('a short write keeps the last flushed cursor after reopening', async () => {
  const files = new MetadataFiles();
  const opened = await openSyncMetadata(database, files.directory);

  opened.setItem(cursor, 'cursor created');
  opened.setItem(cursor, 'cursor last acknowledged');
  files.shortWrite = true;
  expect(() => opened.setItem(cursor, 'cursor interrupted')).toThrow('Incomplete sync metadata');
  expect(opened.getItem(cursor)).toBe('cursor last acknowledged');

  const reopened = await openSyncMetadata(database, files.directory);

  expect(reopened.getItem(cursor)).toBe('cursor last acknowledged');
  reopened.setItem(cursor, 'cursor recovered');
  expect((await openSyncMetadata(database, files.directory)).getItem(cursor)).toBe(
    'cursor recovered'
  );
});

test('raw metadata remains readable until a replacement has flushed', async () => {
  const files = new MetadataFiles();

  files.seed(cursor + '.meta', '{"cursor":"previous"}');
  files.seed(recovery + '.meta', 'pending');
  const opened = await openSyncMetadata(database, files.directory);

  expect(opened.getItem(cursor)).toBe('{"cursor":"previous"}');
  files.shortWrite = true;
  expect(() => opened.setItem(cursor, '{"cursor":"torn"}')).toThrow('Incomplete sync metadata');

  const reopened = await openSyncMetadata(database, files.directory);

  expect(reopened.getItem(cursor)).toBe('{"cursor":"previous"}');
  expect(reopened.getItem(recovery)).toBe('pending');
  reopened.setItem(cursor, '{"cursor":"updated"}');
  reopened.setItem(recovery, '');

  const upgraded = await openSyncMetadata(database, files.directory);

  expect(upgraded.getItem(cursor)).toBe('{"cursor":"updated"}');
  expect(upgraded.getItem(recovery)).toBe('');
});
