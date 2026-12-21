import { Injectable } from '@nestjs/common';

import { StudyError } from '#api/errors';
import { BackupParticipants } from '#core/backups';
import { DatabaseService } from '#core/database';
import type { Transaction } from '#core/database';
import { backupDigestSchema } from '#system/api';
import type { BackupId } from '#system/api';

import {
  invalidLibrary,
  invalidRemote,
  remoteBehind,
  remoteMissing,
  syncConflict,
  syncUnavailable
} from './errors.ts';
import { LibraryImage } from './library-image.repository.ts';
import {
  CHUNK_BYTES,
  chunkLength,
  decide,
  decodeManifest,
  encodeManifest,
  remoteChunk,
  sha256
} from './support/manifest.ts';
import type { SyncAction } from './support/manifest.ts';
import type { RemoteStore } from './support/remote-store.ts';
import type {
  Agreed,
  Head,
  LibraryPages,
  LocalImage,
  RestoreState,
  SyncCapabilities,
  SyncOptions,
  SyncResult
} from './sync.types.ts';

const HEAD = 'head';

async function describe(pages: LibraryPages): Promise<LocalImage> {
  const { pageSize, pageCount } = pages;
  const size = pageSize * pageCount;
  const chunks: string[] = [];

  for (let index = 0; index * CHUNK_BYTES < size; index++) {
    chunks.push(await sha256(await localChunk(pages, index)));
  }

  const manifest = { pageSize, pageCount, chunks };

  return { manifest, hash: await sha256(encodeManifest(manifest)) };
}

async function localChunk(pages: LibraryPages, index: number): Promise<Uint8Array<ArrayBuffer>> {
  const size = pages.pageSize * pages.pageCount;

  return remoteChunk(index, await pages.read(index * CHUNK_BYTES, chunkLength(size, index)));
}

/**
 * What to do from the agreed baseline. A head that is this device's own interrupted push is
 * judged against that push. A head on another line than the agreed version may have dropped
 * writes this device made, so it is a conflict rather than a pull. A chosen side wins unless the
 * two copies already match.
 */
function settle(
  agreed: Agreed,
  head: Head | undefined,
  local: string,
  options: SyncOptions & { diverged: boolean }
): SyncAction {
  const decided =
    head !== undefined && head.manifest === agreed.pending
      ? decide(agreed.pending, head.manifest, local)
      : decide(agreed.last, head?.manifest, local, agreed.local ?? agreed.last);
  const action = decided === 'pull' && options.diverged ? 'conflict' : decided;

  return action === 'nothing' ? action : (options.resolve ?? action);
}

/**
 * Whether a push refused as a conflict may have met this device's own interrupted push: one
 * pending, over a head still read as the version agreed before it. A store whose reads lag can
 * have taken that push without showing it yet; one whose reads do not was moved by another
 * device, which the next sync reads. Either way, retrying later decides it on a read that shows
 * what the remote holds, rather than recording a conflict with itself.
 */
function interrupted(error: unknown, agreed: Agreed, head: Head | undefined): boolean {
  return (
    error instanceof StudyError &&
    error.reason === 'sync.conflict' &&
    agreed.pending !== undefined &&
    head?.version === agreed.version
  );
}

/**
 * Keeps the library file in step with a remote copy: fixed 1 MiB chunks named by SHA-256, a
 * manifest per image, and a `head` naming the current manifest, swapped conditionally. Only
 * chunks the other side lacks are transferred. Diverged copies are reported, never merged,
 * unless the caller resolves them. The remote is the caller's: each provider's connected
 * account supplies its own store. The image is prepared as a backup is: every backup
 * participant removes what must stay on the device, such as credentials, so neither the
 * remote nor a device pulling from it ever has them.
 */
@Injectable()
export class SyncEngine {
  constructor(
    private readonly image: LibraryImage,
    private readonly participants: BackupParticipants,
    private readonly database: DatabaseService
  ) {}

  get capabilities(): SyncCapabilities {
    return this.image.capabilities;
  }

  /** A pulled copy waits for a restart; the library cannot be read for sync until then. */
  restartPending(): Promise<boolean> {
    return this.image.restartPending();
  }

  restoreState(id: BackupId): Promise<RestoreState> {
    return this.image.restoreState(id);
  }

  /**
   * Pushes, pulls or does nothing depending on what both sides last agreed on. Rejects with
   * `syncConflict()` when both changed, unless `options.resolve` picks the side that wins.
   */
  async sync(remote: RemoteStore, agreed: Agreed, options: SyncOptions = {}): Promise<SyncResult> {
    const head = await this.head(remote);
    const relation =
      head && agreed.version !== undefined
        ? remote.relation(agreed.version, head.version)
        : 'follows';

    // A lagging read is no change to act on, and nothing about it is worth saving.
    if (relation === 'behind') throw remoteBehind();

    return this.image.open(this.prepare, async (pages) => {
      const local = await describe(pages);
      const action = settle(agreed, head, local.hash, {
        ...options,
        diverged: relation === 'diverged'
      });

      if (action === 'conflict') throw syncConflict();

      if (action === 'push') {
        const version = await this.push(remote, pages, local, head, options).catch(
          (error: unknown) => {
            throw interrupted(error, agreed, head) ? remoteBehind() : error;
          }
        );

        return { action, manifest: local.hash, local: local.hash, version };
      }

      if (action === 'pull')
        return { action, ...(await this.pull(remote, pages, local, head)), version: head?.version };

      return {
        action,
        manifest: head?.manifest ?? local.hash,
        local: local.hash,
        version: head?.version
      };
    });
  }

  /** The hash naming the library's image as it would be sent now. */
  imageHash(): Promise<string> {
    return this.image.open(this.prepare, async (pages) => (await describe(pages)).hash);
  }

  /**
   * Uploads the chunks the remote lacks, then moves `head` from `expected` to the new manifest;
   * answers the head's new version.
   */
  private async push(
    remote: RemoteStore,
    pages: LibraryPages,
    local: LocalImage,
    expected: Head | undefined,
    options: SyncOptions
  ): Promise<string> {
    const stored = new Set(
      (await remote.list('chunks/')).map((name) => name.slice('chunks/'.length))
    );

    for (const [index, hash] of local.manifest.chunks.entries()) {
      if (stored.has(hash)) continue;

      await remote.put(`chunks/${hash}`, await localChunk(pages, index));
      stored.add(hash);
    }

    await remote.put(`manifests/${local.hash}`, encodeManifest(local.manifest));
    await options.intend?.(local.hash);

    return remote.put(HEAD, new TextEncoder().encode(local.hash), expected?.version ?? 'absent');
  }

  /**
   * Writes the remote image from the chunks that differ from the local one, downloaded one at a
   * time, and stages it to replace the library at the next start.
   */
  private async pull(
    remote: RemoteStore,
    pages: LibraryPages,
    local: LocalImage,
    head: Head | undefined
  ): Promise<{ manifest: string; restore: BackupId }> {
    if (!this.image.capabilities.apply) throw syncUnavailable();

    if (!head) throw remoteMissing();

    const manifest = decodeManifest(await this.verified(remote, 'manifests/', head.manifest));

    if (!manifest) throw invalidRemote();

    const size = manifest.pageSize * manifest.pageCount;
    const restore = await pages.apply(manifest.pageSize, manifest.pageCount, async (index) => {
      const hash = manifest.chunks[index];

      if (hash === undefined) throw invalidRemote();

      if (local.manifest.chunks[index] === hash) return undefined;

      const bytes = await this.verified(remote, 'chunks/', hash);

      if (bytes.length !== chunkLength(size, index)) throw invalidRemote();

      return bytes;
    });

    return { manifest: head.manifest, restore };
  }

  private readonly prepare = async (tx: Transaction): Promise<void> => {
    if (!(await this.participants.sanitize(tx))) throw invalidLibrary();

    await this.database.forgetRevisions(tx);
  };

  private async head(remote: RemoteStore): Promise<Head | undefined> {
    const stored = await remote.get(HEAD);

    if (!stored) return undefined;

    const manifest = backupDigestSchema.safeParse(new TextDecoder().decode(stored.bytes));

    if (!manifest.success) throw invalidRemote();

    return { manifest: manifest.data, version: stored.version };
  }

  /** The object named by its content hash, rejected unless its bytes still hash to that name. */
  private async verified(remote: RemoteStore, prefix: string, hash: string): Promise<Uint8Array> {
    const stored = await remote.get(prefix + hash);

    if (!stored || (await sha256(new Uint8Array(stored.bytes))) !== hash) throw invalidRemote();

    return stored.bytes;
  }
}
