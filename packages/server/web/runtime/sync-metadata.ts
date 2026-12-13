import { CryptoHasher } from './bun.ts';

// The regular DOM typings omit the worker-only synchronous OPFS methods.
interface MetadataFile {
  getSize(): number;
  read(buffer: Uint8Array, options: { at: number }): number;
  write(buffer: Uint8Array, options: { at: number }): number;
  truncate(size: number): void;
  flush(): void;
}

type WorkerFile = FileSystemFileHandle & { createSyncAccessHandle(): Promise<MetadataFile> };

type Metadata = { version: number; value: string };

const prefix = 'study-sync-metadata-v1\n';

const bodyOffset = prefix.length + 64;

const encoder = new TextEncoder();

const decoder = new TextDecoder('utf-8', { fatal: true });

const digest = (body: string) => new CryptoHasher('sha256').update(body).digest('hex');

function readSlot(file: MetadataFile, legacy = false): Metadata | undefined {
  const bytes = new Uint8Array(file.getSize());

  if (!bytes.length || file.read(bytes, { at: 0 }) !== bytes.length) return;

  try {
    const text = decoder.decode(bytes);

    if (!text.startsWith(prefix)) return legacy ? { version: 0, value: text } : undefined;

    const body = text.slice(bodyOffset);

    if (text.slice(prefix.length, bodyOffset) !== digest(body)) return;

    const [version, value] = JSON.parse(body) as [number, string];

    if (Number.isSafeInteger(version) && version > 0 && typeof value === 'string')
      return { version, value };
  } catch {
    // A torn or incomplete record does not invalidate the other slot.
  }
}

function bindMetadata(primary: MetadataFile, alternate: MetadataFile) {
  const first = readSlot(primary, true);
  const second = readSlot(alternate);
  let latest = first;
  let next = alternate;

  if (second && (!first || second.version > first.version)) {
    latest = second;
    next = primary;
  }

  if (!latest && primary.getSize()) throw new Error('Unreadable sync metadata');

  return {
    get: () => latest?.value ?? null,
    set(value: string) {
      const version = (latest?.version ?? 0) + 1;
      const body = JSON.stringify([version, value]);
      const bytes = encoder.encode(prefix + digest(body) + body);

      if (next.write(bytes, { at: 0 }) !== bytes.length)
        throw new Error('Incomplete sync metadata write');

      next.truncate(bytes.length);
      next.flush();
      latest = { version, value };
      next = next === primary ? alternate : primary;
    }
  };
}

async function openFile(root: FileSystemDirectoryHandle, name: string): Promise<MetadataFile> {
  const file = (await root.getFileHandle(name, { create: true })) as WorkerFile;

  return file.createSyncAccessHandle();
}

/**
 * Turso Sync 0.8.4 uses localStorage for its cursor and recovery marker.
 * Hold their OPFS handles under the database's Web Lock. Alternate between
 * two checksummed slots so a torn write leaves the previous value readable.
 */
export async function openSyncMetadata(
  database: string,
  root: FileSystemDirectoryHandle
): Promise<Pick<Storage, 'getItem' | 'setItem'>> {
  const entries = new Map<string, ReturnType<typeof bindMetadata>>();

  for (const suffix of ['-replace-base-apply', '-info']) {
    const key = database + suffix;
    // The engine reserves the unsuffixed names. The primary slot can contain a legacy raw value.
    const primary = await openFile(root, key + '.meta');
    const alternate = await openFile(root, key + '.meta.next');

    entries.set(key, bindMetadata(primary, alternate));
  }

  function metadata(key: string) {
    const entry = entries.get(key);

    if (!entry) throw new Error('Unsupported Turso sync metadata key');

    return entry;
  }

  return {
    getItem: (key) => metadata(key).get(),
    setItem: (key, value) => metadata(key).set(value)
  };
}
