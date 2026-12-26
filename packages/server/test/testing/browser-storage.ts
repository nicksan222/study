/** An in-memory origin private file system, so tests run the browser's SQLite storage as it is. */

import type { Sqlite3Static } from '@sqlite.org/sqlite-wasm';

import { WasmSqlite } from '#core/database/web';

const missing = () => new DOMException('No such entry', 'NotFoundError');

const full = () => new DOMException('The quota has been exceeded', 'QuotaExceededError');

class StoredFile {
  readonly kind = 'file';
  bytes = new Uint8Array();

  clone(): StoredFile {
    const file = new StoredFile();

    file.bytes = this.bytes.slice();

    return file;
  }
}

class StoredDirectory {
  readonly kind = 'directory';
  readonly entries = new Map<string, StoredDirectory | StoredFile>();

  clone(): StoredDirectory {
    const directory = new StoredDirectory();

    for (const [name, entry] of this.entries) directory.entries.set(name, entry.clone());

    return directory;
  }

  get size(): number {
    return [...this.entries.values()].reduce(
      (total, entry) => total + (entry.kind === 'file' ? entry.bytes.length : entry.size),
      0
    );
  }
}

/** One origin's files. Every change passes through `change`, where storage can fill or stop. */
export class BrowserStorage {
  /** Bytes the origin may hold. */
  quota = Infinity;
  /** Called after each durable change; `copy()` in it is what a closed tab would leave. */
  changed: (() => void) | undefined;

  constructor(readonly root = new StoredDirectory()) {}

  /** Bytes the origin holds. */
  get used(): number {
    return this.root.size;
  }

  copy(): BrowserStorage {
    return new BrowserStorage(this.root.clone());
  }

  /** Makes this the storage of the current origin until the returned function runs. */
  mount(): () => void {
    const previous = Object.getOwnPropertyDescriptor(navigator, 'storage');
    const locks = Object.getOwnPropertyDescriptor(navigator, 'locks');

    Object.assign(globalThis, {
      FileSystemHandle: Handle,
      FileSystemDirectoryHandle: DirectoryHandle,
      FileSystemFileHandle: FileHandle
    });
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { getDirectory: async () => new DirectoryHandle('', this, this.root) }
    });
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (name: string, _options: unknown, work: (lock: unknown) => unknown) =>
          work({ name })
      }
    });

    return () => {
      for (const name of ['FileSystemHandle', 'FileSystemDirectoryHandle', 'FileSystemFileHandle'])
        Reflect.deleteProperty(globalThis, name);

      for (const [name, descriptor] of [
        ['storage', previous],
        ['locks', locks]
      ] as const)
        if (descriptor) Object.defineProperty(navigator, name, descriptor);
        else Reflect.deleteProperty(navigator, name);
    };
  }
}

function change(storage: BrowserStorage, growth: number, apply: () => void): void {
  if (growth > 0 && storage.root.size + growth > storage.quota) throw full();

  apply();
  storage.changed?.();
}

abstract class Handle {
  constructor(
    readonly name: string,
    protected readonly storage: BrowserStorage
  ) {}
}

class DirectoryHandle extends Handle {
  readonly kind = 'directory';

  constructor(
    name: string,
    storage: BrowserStorage,
    private readonly directory: StoredDirectory
  ) {
    super(name, storage);
  }

  async getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle> {
    const entry = this.entry(name, options?.create ? () => new StoredDirectory() : undefined);

    if (entry.kind !== 'directory') throw new DOMException('Not a directory', 'TypeMismatchError');

    return new DirectoryHandle(name, this.storage, entry);
  }

  async getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle> {
    const entry = this.entry(name, options?.create ? () => new StoredFile() : undefined);

    if (entry.kind !== 'file') throw new DOMException('Not a file', 'TypeMismatchError');

    return new FileHandle(name, this.storage, entry);
  }

  async removeEntry(name: string): Promise<void> {
    if (!this.directory.entries.has(name)) throw missing();

    change(this.storage, 0, () => this.directory.entries.delete(name));
  }

  async *values(): AsyncGenerator<DirectoryHandle | FileHandle> {
    for (const [name, entry] of this.directory.entries)
      yield entry.kind === 'file'
        ? new FileHandle(name, this.storage, entry)
        : new DirectoryHandle(name, this.storage, entry);
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<[string, DirectoryHandle | FileHandle]> {
    for await (const handle of this.values()) yield [handle.name, handle];
  }

  private entry(name: string, create?: () => StoredDirectory | StoredFile) {
    const existing = this.directory.entries.get(name);

    if (existing) return existing;

    if (!create) throw missing();

    const created = create();

    change(this.storage, 0, () => this.directory.entries.set(name, created));

    return created;
  }
}

class FileHandle extends Handle {
  readonly kind = 'file';

  constructor(
    name: string,
    storage: BrowserStorage,
    private readonly file: StoredFile
  ) {
    super(name, storage);
  }

  async getFile(): Promise<File> {
    return new File([this.file.bytes.slice()], this.name);
  }

  async createSyncAccessHandle() {
    const { file, storage } = this;

    const resize = (size: number) => {
      const bytes = new Uint8Array(size);

      bytes.set(file.bytes.subarray(0, size));
      file.bytes = bytes;
    };

    return {
      read(target: Uint8Array, { at }: { at: number }): number {
        const bytes = file.bytes.subarray(at, at + target.length);

        target.set(bytes);

        return bytes.length;
      },
      write(source: Uint8Array, { at }: { at: number }): number {
        const end = at + source.length;

        // A tab closed part way through a large write leaves the first part of it.
        const parts = source.length > 65_536 ? 2 : 1;

        for (let part = 0; part < parts; part++) {
          const from = Math.floor((source.length * part) / parts);
          const to = Math.floor((source.length * (part + 1)) / parts);

          change(storage, end - file.bytes.length, () => {
            if (at + to > file.bytes.length) resize(at + to);

            file.bytes.set(source.subarray(from, to), at + from);
          });
        }

        return source.length;
      },
      truncate: (size: number) => change(storage, size - file.bytes.length, () => resize(size)),
      getSize: () => file.bytes.length,
      flush: () => {},
      close: () => {}
    };
  }

  /** Contents become visible, whole, when the writer closes. */
  async createWritable() {
    const { file, storage } = this;
    let written = new Uint8Array();

    return {
      async write(content: Uint8Array | string) {
        written = typeof content === 'string' ? new TextEncoder().encode(content) : content.slice();
      },
      async close() {
        change(storage, written.length - file.bytes.length, () => {
          file.bytes = written;
        });
      },
      abort: async () => {}
    };
  }
}

/** The build browsers load; under Bun the package resolves to one without file storage. */
export class BrowserWasmSqlite extends WasmSqlite {
  protected override async init(): Promise<Sqlite3Static> {
    const build = (await import(
      new URL('index.mjs', import.meta.resolve('@sqlite.org/sqlite-wasm')).href
    )) as { default: () => Promise<Sqlite3Static> };

    return build.default();
  }
}
