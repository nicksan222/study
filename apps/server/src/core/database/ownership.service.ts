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

    const { canonical, identity } = await canonicalPath(path);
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

interface CanonicalPath {
  /** The absolute path the database opens, with a symlinked file resolved to its target. */
  readonly canonical: string;
  /** The parent directory's device and inode plus the file name, equal for every alias. */
  readonly identity: string;
}

/** Path identity must survive replacing the database inode during restore. */
async function canonicalPath(path: string): Promise<CanonicalPath> {
  const absolute = Bun.fileURLToPath(Bun.pathToFileURL(path));
  const exists = await Bun.file(absolute).exists();
  const canonical = exists ? Bun.resolveSync(absolute, '/') : absolute;

  if (exists && (await Bun.file(canonical).stat()).nlink > 1)
    throw new StudyError('unsupported', 'Hard-linked database paths cannot be owned exclusively');

  const url = Bun.pathToFileURL(canonical);
  const name = decodeURIComponent(url.pathname.slice(url.pathname.lastIndexOf('/') + 1));
  const directory = await Bun.file(Bun.fileURLToPath(new URL('.', url))).stat();

  const fileName = process.platform === 'win32' ? name.toLowerCase() : name;

  return { canonical, identity: `${directory.dev}:${directory.ino}/${fileName}` };
}
