import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';

import { digest } from '../snapshots/backup-artifact.ts';
import {
  contentIdentity,
  schemaIdentity,
  SupportedSchema
} from '../snapshots/snapshot-identity.ts';
import { invalidBackup } from '../snapshots/snapshot.ts';
import type { Snapshot } from '../snapshots/snapshot.ts';
import { SnapshotHost, SnapshotStrategy } from '../strategies/snapshot.strategy.ts';
import { WasmSqlite } from './wasm-sqlite.ts';

/** The directory and file name a path below a `.backups` root stands for. */
function plainFile(path: string): { root: string; name: string } {
  const end = path.lastIndexOf('/');

  return { root: path.slice(0, end), name: path.slice(end + 1) };
}

/** The value, or `undefined` when the origin private file system has no such entry. */
async function present<T>(entry: Promise<T>): Promise<T | undefined> {
  try {
    return await entry;
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;

    throw error;
  }
}

/**
 * The origin private file system: database files among SQLite's own, which cannot be renamed,
 * and plain files in a directory of their own, replaced when their writer closes.
 */
@Injectable()
@SnapshotHost({ atomicReplace: false })
export class WebSnapshotStrategy extends SnapshotStrategy {
  private supported: Promise<SupportedSchema> | undefined;

  constructor(private readonly sqlite: WasmSqlite) {
    super();
  }

  async prepare(root: string): Promise<void> {
    const storage = await navigator.storage.getDirectory();

    await storage.getDirectoryHandle(encodeURIComponent(root), { create: true });
  }

  async reopen(root: string): Promise<boolean> {
    const directory = await this.directory(root);

    if (!directory) return false;

    // A new file is empty until its first writer closes.
    for (const name of await this.names(root)) {
      const file = await directory.getFileHandle(name);

      if ((await file.getFile()).size === 0) await directory.removeEntry(name);
    }

    return true;
  }

  async names(root: string): Promise<string[]> {
    const names: string[] = [];

    for await (const entry of (await this.directory(root))?.values() ?? [])
      if (entry.kind === 'file') names.push(entry.name);

    return names;
  }

  async exists(path: string): Promise<boolean> {
    return (await this.sqlite.has(path)) || (await this.file(path)) !== undefined;
  }

  async read(path: string, maximum: number): Promise<Uint8Array> {
    if (await this.sqlite.has(path)) {
      const bytes = await this.sqlite.read(path);

      if (bytes.length > maximum) throw invalidBackup();

      return bytes;
    }

    const file = await (await this.file(path))?.getFile();

    if (!file || file.size > maximum || file.size < 1) throw invalidBackup();

    return new Uint8Array(await file.arrayBuffer());
  }

  async write(path: string, content: Uint8Array | string): Promise<void> {
    const { root, name } = plainFile(path);
    const directory = await this.directory(root);

    if (!directory) throw invalidBackup();

    const replaces = (await this.file(path)) !== undefined;
    const file = await directory.getFileHandle(name, { create: true });

    try {
      if (!('createWritable' in file))
        throw new StudyError('unsupported', 'This browser cannot write backups');

      const writer = await file.createWritable();

      try {
        await writer.write(content as Uint8Array<ArrayBuffer> | string);
        await writer.close();
      } catch (error) {
        // Already closed or errored writers have nothing left to abort.
        await writer.abort().catch(() => {});

        throw error;
      }
    } catch (error) {
      if (!replaces) await directory.removeEntry(name);

      throw error;
    }
  }

  writeDatabase(path: string, bytes: Uint8Array): Promise<void> {
    return this.sqlite.write(path, bytes);
  }

  async remove(path: string): Promise<void> {
    const { root, name } = plainFile(path);

    if (await this.file(path)) await (await this.directory(root))?.removeEntry(name);
  }

  removeDatabase(path: string): Promise<void> {
    return this.sqlite.remove(path);
  }

  async digest(path: string): Promise<string> {
    return digest(await this.sqlite.read(path));
  }

  async replace(staged: string, path: string): Promise<void> {
    await this.writeDatabase(path, await this.sqlite.read(staged));
  }

  async supportedSchema(): Promise<string> {
    return (await this.supportedByThisVersion()).identity;
  }

  async open(path: string): Promise<Snapshot> {
    // Opening an absent file would create it.
    if (!(await this.sqlite.has(path))) throw invalidBackup();

    const supported = await this.supportedByThisVersion();
    const connection = await this.sqlite.connect(path);

    try {
      supported.validate(connection);
      connection.exec('PRAGMA recursive_triggers = ON;');
    } catch (error) {
      connection.close();

      throw error;
    }

    return {
      orm: connection.orm,
      schemaIdentity: () => schemaIdentity(connection),
      contentIdentity: () => contentIdentity(connection),
      // The pool keeps no write-ahead log: a file between transactions is complete.
      detach: () => {},
      compact: () => connection.exec('VACUUM;'),
      copy: async (target) => this.sqlite.write(target, await this.sqlite.read(path)),
      close: () => connection.close()
    };
  }

  private supportedByThisVersion(): Promise<SupportedSchema> {
    return (this.supported ??= this.readSupported());
  }

  private async readSupported(): Promise<SupportedSchema> {
    const connection = await this.sqlite.migrated(':memory:');

    try {
      return new SupportedSchema(connection);
    } finally {
      connection.close();
    }
  }

  private async directory(root: string): Promise<FileSystemDirectoryHandle | undefined> {
    const storage = await navigator.storage.getDirectory();

    return present(storage.getDirectoryHandle(encodeURIComponent(root)));
  }

  private async file(path: string): Promise<FileSystemFileHandle | undefined> {
    const { root, name } = plainFile(path);
    const directory = await this.directory(root);

    return directory && present(directory.getFileHandle(name));
  }
}
