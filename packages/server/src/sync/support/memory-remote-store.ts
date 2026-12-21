import { syncConflict } from '../errors.ts';
import type { RemoteObject } from '../sync.types.ts';
import { RemoteStore } from './remote-store.ts';

/** A process-local remote, for tests and as the reference behavior of a provider adapter. */
export class MemoryRemoteStore extends RemoteStore {
  private readonly objects = new Map<string, RemoteObject>();
  private written = 0;

  async get(name: string): Promise<RemoteObject | undefined> {
    return this.objects.get(name);
  }

  async put(name: string, bytes: Uint8Array, ifVersion?: string | 'absent'): Promise<string> {
    const stored = this.objects.get(name);

    if (ifVersion !== undefined && (stored?.version ?? 'absent') !== ifVersion)
      throw syncConflict();

    const version = String(++this.written);

    this.objects.set(name, { bytes: bytes.slice(), version });

    return version;
  }

  async list(prefix: string): Promise<readonly string[]> {
    return [...this.objects.keys()].filter((name) => name.startsWith(prefix));
  }
}
