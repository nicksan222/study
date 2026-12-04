import { realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { Injectable } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import { CryptoHasher, listen } from 'bun';
import type { SocketHandler } from 'bun';

export interface DatabaseLease {
  /** The canonical path the lease protects. */
  readonly path: string;
  release(): Promise<void>;
}

/**
 * Exclusive process-lifetime ownership of a database path. Kernel-held bindings release on
 * process exit without stale filesystem entries: Linux binds an abstract socket named by the
 * path hash, other platforms a loopback port. Occupied endpoints always fail closed.
 */
@Injectable()
export class OwnershipService {
  async acquire(path: string): Promise<DatabaseLease> {
    if (path === ':memory:') return { path, release: async () => {} };

    const canonical = await canonicalPath(path);
    const identity = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
    const digest = new CryptoHasher('sha256').update(identity).digest('hex');
    const socket: SocketHandler = {
      data: () => {},
      open: (connection) => {
        connection.end();
      }
    };

    let server: { stop(closeActiveConnections?: boolean): void };

    try {
      server =
        process.platform === 'linux'
          ? listen({ unix: `\0study-database-${digest}`, socket })
          : listen({
              hostname: '127.0.0.1',
              port: 1024 + (Number.parseInt(digest.slice(0, 8), 16) % 64512),
              socket
            });
    } catch (cause) {
      throw new StudyError('transient', 'Database ownership is unavailable', { cause });
    }

    let released: Promise<void> | undefined;

    return {
      path: canonical,
      release: () =>
        (released ??= Promise.resolve().then(() => {
          server.stop(true);
        }))
    };
  }
}

/** Path identity must survive replacing the database inode during restore. */
async function canonicalPath(path: string): Promise<string> {
  const absolute = resolve(path);
  const file = Bun.file(absolute);

  if (!(await file.exists())) return join(await realpath(dirname(absolute)), basename(absolute));

  const canonical = await realpath(absolute);

  if ((await Bun.file(canonical).stat()).nlink > 1)
    throw new StudyError('unsupported', 'Hard-linked database paths cannot be owned exclusively');

  return canonical;
}
